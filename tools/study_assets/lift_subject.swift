// Cuts the subject out of a photograph with the foreground segmentation built into macOS (14 and later),
// keeping the largest thing it finds, with a transparent margin round it.
//   swift tools/study_assets/lift_subject.swift photo.jpg cutout.png
import CoreImage
import Foundation
import ImageIO
import Vision

let args = CommandLine.arguments
guard args.count == 3,
      let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: args[1]) as CFURL, nil),
      let photo = CGImageSourceCreateImageAtIndex(src, 0, nil)
else { print("usage: lift_subject.swift photo cutout.png"); exit(1) }

let request = VNGenerateForegroundInstanceMaskRequest()
let handler = VNImageRequestHandler(cgImage: photo, options: [:])
try handler.perform([request])
guard let result = request.results?.first else { print("no subject found"); exit(2) }

let context = CIContext()
var best: CGImage? = nil
for i in result.allInstances {
    let buffer = try result.generateMaskedImage(ofInstances: IndexSet(integer: i), from: handler,
                                                croppedToInstancesExtent: true)
    let image = CIImage(cvPixelBuffer: buffer)
    guard let cut = context.createCGImage(image, from: image.extent) else { continue }
    if best == nil || cut.width * cut.height > best!.width * best!.height { best = cut }
}
guard let cut = best else { print("no subject found"); exit(2) }

let pad = Int((Double(max(cut.width, cut.height)) * 0.08).rounded())
let width = cut.width + 2 * pad, height = cut.height + 2 * pad
let canvas = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                       space: CGColorSpace(name: CGColorSpace.sRGB)!,
                       bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
canvas.draw(cut, in: CGRect(x: pad, y: pad, width: cut.width, height: cut.height))
let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: args[2]) as CFURL, "public.png" as CFString, 1, nil)!
CGImageDestinationAddImage(dest, canvas.makeImage()!, nil)
CGImageDestinationFinalize(dest)
print("instances \(result.allInstances.count), cut-out \(width)x\(height)")
