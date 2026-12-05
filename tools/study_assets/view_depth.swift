// view_depth — depth of a single photograph for the study window, on-device.
//
//   view_depth MODEL.mlpackage PHOTO OUT_DIR [--width 2560]
//
// Runs Apple's CoreML build of Depth Anything V2 (small) on PHOTO and writes into OUT_DIR:
//   view.jpg    the photo, upright, at most --width wide
//   depth.png   R: nearness (disparity, 0 the farthest .. 1 the nearest), G: sky, B: 0
// The depth is brought back up to the photo's detail by a joint bilateral upsampling guided by the
// photo (so that its edges follow the photo's), then grown a little over the far side of each edge
// (so that a near thing's outline moves with it instead of tearing off a rim).
// window_view.py compiles this once into cache/bin and runs it.

import Foundation
import CoreML
import CoreVideo
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

func fail(_ msg: String) -> Never {
    FileHandle.standardError.write((msg + "\n").data(using: .utf8)!)
    exit(1)
}

let args = CommandLine.arguments
guard args.count >= 4 else { fail("usage: view_depth MODEL.mlpackage PHOTO OUT_DIR [--width N]") }
let modelURL = URL(fileURLWithPath: args[1])
let photoURL = URL(fileURLWithPath: args[2])
let outDir = URL(fileURLWithPath: args[3])
var maxWidth = 2560
if let i = args.firstIndex(of: "--width"), i + 1 < args.count, let w = Int(args[i + 1]) { maxWidth = w }

// the photo, turned upright as its EXIF says, at most maxWidth wide
guard let src = CGImageSourceCreateWithURL(photoURL as CFURL, nil),
      let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
      let pw = props[kCGImagePropertyPixelWidth] as? Int, let ph = props[kCGImagePropertyPixelHeight] as? Int else {
    fail("cannot read \(photoURL.path)")
}
let turned = ((props[kCGImagePropertyOrientation] as? Int) ?? 1) >= 5
let (uw, uh) = turned ? (ph, pw) : (pw, ph)
let scale = min(1.0, Double(maxWidth) / Double(uw))
let opts: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: Int((Double(max(uw, uh)) * scale).rounded()),
]
guard let photo = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { fail("cannot decode \(photoURL.path)") }

let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

// pixels of an image drawn at w×h, RGBA, top row first
func pixels(_ im: CGImage, _ w: Int, _ h: Int) -> [UInt8] {
    var px = [UInt8](repeating: 0, count: w * h * 4)
    px.withUnsafeMutableBytes { buf in
        let c = CGContext(data: buf.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                          space: sRGB, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        c.interpolationQuality = .high
        c.draw(im, in: CGRect(x: 0, y: 0, width: w, height: h))
    }
    return px
}

func write(_ im: CGImage, _ url: URL, _ type: UTType, _ quality: Double? = nil) {
    guard let d = CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil) else { fail("cannot write \(url.path)") }
    var o: [CFString: Any] = [:]
    if let q = quality { o[kCGImageDestinationLossyCompressionQuality] = q }
    CGImageDestinationAddImage(d, im, o as CFDictionary)
    if !CGImageDestinationFinalize(d) { fail("cannot write \(url.path)") }
}

// ------------------------------------------------------------------ the network
let compiled = try MLModel.compileModel(at: modelURL)
let cfg = MLModelConfiguration(); cfg.computeUnits = .all
let model = try MLModel(contentsOf: compiled, configuration: cfg)
guard let inName = model.modelDescription.inputDescriptionsByName.keys.first,
      let outName = model.modelDescription.outputDescriptionsByName.keys.first,
      let ic = model.modelDescription.inputDescriptionsByName[inName]?.imageConstraint else { fail("unexpected model") }
let nw = ic.pixelsWide, nh = ic.pixelsHigh
var pb: CVPixelBuffer?
CVPixelBufferCreate(nil, nw, nh, kCVPixelFormatType_32BGRA, [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary, &pb)
guard let input = pb else { fail("no pixel buffer") }
CVPixelBufferLockBaseAddress(input, [])
let ctx = CGContext(data: CVPixelBufferGetBaseAddress(input), width: nw, height: nh, bitsPerComponent: 8,
                    bytesPerRow: CVPixelBufferGetBytesPerRow(input), space: sRGB,
                    bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
ctx.interpolationQuality = .high
ctx.draw(photo, in: CGRect(x: 0, y: 0, width: nw, height: nh))
CVPixelBufferUnlockBaseAddress(input, [])
let result = try model.prediction(from: MLDictionaryFeatureProvider(dictionary: [inName: MLFeatureValue(pixelBuffer: input)]))
guard let depthPB = result.featureValue(for: outName)?.imageBufferValue else { fail("no depth") }
let dw = CVPixelBufferGetWidth(depthPB), dh = CVPixelBufferGetHeight(depthPB)
var low = [Float](repeating: 0, count: dw * dh)
CVPixelBufferLockBaseAddress(depthPB, .readOnly)
let fmt = CVPixelBufferGetPixelFormatType(depthPB)
let base = CVPixelBufferGetBaseAddress(depthPB)!, rowBytes = CVPixelBufferGetBytesPerRow(depthPB)
for y in 0..<dh {
    let row = base + y * rowBytes
    for x in 0..<dw {
        if fmt == kCVPixelFormatType_OneComponent16Half {
            low[y * dw + x] = Float(row.assumingMemoryBound(to: Float16.self)[x])
        } else if fmt == kCVPixelFormatType_OneComponent32Float {
            low[y * dw + x] = row.assumingMemoryBound(to: Float.self)[x]
        } else {
            low[y * dw + x] = Float(row.assumingMemoryBound(to: UInt8.self)[x])
        }
    }
}
CVPixelBufferUnlockBaseAddress(depthPB, .readOnly)

// (the network's output is an inverse depth up to scale and shift: made to run 0 .. 1, the odd
// stray value at either end left out; the sky it gives as the very farthest, the hills a hair nearer)
let mn = low.min()!, mx = low.max()!
let skyLow: [Float] = low.map { ($0 - mn) / max(1e-6, mx - mn) < 0.0012 ? 1 : 0 }
let sorted = low.sorted()
let lo = sorted[Int(Double(sorted.count) * 0.001)], hi = sorted[Int(Double(sorted.count) * 0.999)]
for i in 0..<low.count { low[i] = min(1, max(0, (low[i] - lo) / max(1e-6, hi - lo))) }

// ------------------------------------------------------------------ up to the photo's detail
let W = min(1280, photo.width), H = Int((Double(W) * Double(photo.height) / Double(photo.width)).rounded())
let guide = pixels(photo, W, H)
let guideLow = pixels(photo, dw, dh)
let nearBuf = UnsafeMutableBufferPointer<Float>.allocate(capacity: W * H)
let skyBuf = UnsafeMutableBufferPointer<Float>.allocate(capacity: W * H)
let R = 3
let spread: Float = 2 * 1.2 * 1.2, tone: Float = 2 * 18 * 18 * 3
DispatchQueue.concurrentPerform(iterations: H) { (y: Int) in
    let fy: Float = (Float(y) + 0.5) * Float(dh) / Float(H) - 0.5
    for x in 0..<W {
        let fx: Float = (Float(x) + 0.5) * Float(dw) / Float(W) - 0.5
        let cx = Int(fx.rounded()), cy = Int(fy.rounded())
        let g = (y * W + x) * 4
        let r0 = Float(guide[g]), g0 = Float(guide[g + 1]), b0 = Float(guide[g + 2])
        var sum: Float = 0, ssum: Float = 0, wsum: Float = 0
        for j in max(0, cy - R)...min(dh - 1, cy + R) {
            for i in max(0, cx - R)...min(dw - 1, cx + R) {
                let k = (j * dw + i) * 4
                let dr: Float = r0 - Float(guideLow[k])
                let dg: Float = g0 - Float(guideLow[k + 1])
                let db: Float = b0 - Float(guideLow[k + 2])
                let ex: Float = Float(i) - fx, ey: Float = Float(j) - fy
                let colour: Float = (dr * dr + dg * dg + db * db) / tone
                let place: Float = (ex * ex + ey * ey) / spread
                let w: Float = exp(-place - colour) + 1e-8
                sum += w * low[j * dw + i]
                ssum += w * skyLow[j * dw + i]
                wsum += w
            }
        }
        nearBuf[y * W + x] = sum / wsum
        skyBuf[y * W + x] = ssum / wsum
    }
}
let near = Array(nearBuf), skyUp = Array(skyBuf)
nearBuf.deallocate(); skyBuf.deallocate()

// sky: what the network puts farthest, its edge brought up with the depth, reached from the top edge
var sky = [UInt8](repeating: 0, count: W * H)
func skyLike(_ x: Int, _ y: Int) -> Bool { skyUp[y * W + x] > 0.5 }
var stack: [(Int, Int)] = []
for x in 0..<W where skyLike(x, 0) { sky[x] = 255; stack.append((x, 0)) }
while let (x, y) = stack.popLast() {
    for (nx, ny) in [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)] where nx >= 0 && ny >= 0 && nx < W && ny < H {
        if sky[ny * W + nx] == 0 && skyLike(nx, ny) { sky[ny * W + nx] = 255; stack.append((nx, ny)) }
    }
}
// (its edge softened over a couple of pixels)
var soft = [Float](repeating: 0, count: W * H)
for y in 0..<H {
    for x in 0..<W {
        var s: Float = 0, n: Float = 0
        for j in max(0, y - 1)...min(H - 1, y + 1) { for i in max(0, x - 1)...min(W - 1, x + 1) { s += Float(sky[j * W + i]); n += 1 } }
        soft[y * W + x] = s / n
    }
}

// the near side of each edge grown outward a few pixels, then a light blur
func maxFilter(_ a: [Float], _ r: Int, _ horizontal: Bool) -> [Float] {
    var out = a
    for y in 0..<H {
        for x in 0..<W {
            var m = a[y * W + x]
            for d in -r...r {
                let i = horizontal ? x + d : x, j = horizontal ? y : y + d
                if i >= 0 && j >= 0 && i < W && j < H { m = max(m, a[j * W + i]) }
            }
            out[y * W + x] = m
        }
    }
    return out
}
func boxBlur(_ a: [Float], _ r: Int, _ horizontal: Bool) -> [Float] {
    var out = a
    for y in 0..<H {
        for x in 0..<W {
            var s: Float = 0, n: Float = 0
            for d in -r...r {
                let i = horizontal ? x + d : x, j = horizontal ? y : y + d
                if i >= 0 && j >= 0 && i < W && j < H { s += a[j * W + i]; n += 1 }
            }
            out[y * W + x] = s / n
        }
    }
    return out
}
var grown = maxFilter(maxFilter(near, 3, true), 3, false)
grown = boxBlur(boxBlur(grown, 2, true), 2, false)

var out = [UInt8](repeating: 255, count: W * H * 4)
for i in 0..<W * H {
    out[i * 4] = UInt8(min(255, max(0, (grown[i] * 255).rounded())))
    out[i * 4 + 1] = UInt8(soft[i].rounded())
    out[i * 4 + 2] = 0
    out[i * 4 + 3] = 255
}

try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
let depthImage: CGImage = out.withUnsafeMutableBytes { buf in
    CGContext(data: buf.baseAddress, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4, space: sRGB,
              bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!.makeImage()!
}
write(depthImage, outDir.appendingPathComponent("depth.png"), .png)
write(photo, outDir.appendingPathComponent("view.jpg"), .jpeg, 0.9)
try? FileManager.default.removeItem(at: compiled)
print("{\"width\": \(photo.width), \"height\": \(photo.height), \"depthWidth\": \(W), \"depthHeight\": \(H)}")
