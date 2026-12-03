// vision_ocr — text of scanned PDF pages with macOS Vision (the Live Text engine), on-device.
//
//   vision_ocr BOOK.pdf FIRST LAST [LANG ...]      (pages 1-based; LANG e.g. en-US, default en-US)
//
// One JSON object per page on stdout:
//   {"page": 7, "W": 612, "H": 792, "lines": [{"text": "...", "conf": 0.98,
//     "box": [x0, y0, x1, y1], "words": [["word", x0, y0, x1, y1, ink], ...]}, ...]}
// ink: share of dark pixels in the word's box (bold type has clearly more)
// Coordinates are PDF points of the crop box, origin top left (as pdftotext -bbox-layout gives them).
// build.py compiles this once into cache/bin (swiftc -O) and calls it page by page.

import Foundation
import AppKit
import PDFKit
import Vision

func fail(_ msg: String) -> Never {
    FileHandle.standardError.write((msg + "\n").data(using: .utf8)!)
    exit(1)
}

let args = CommandLine.arguments
guard args.count >= 4, let first = Int(args[2]), let last = Int(args[3]) else {
    fail("usage: vision_ocr BOOK.pdf FIRST LAST [LANG ...]")
}
let langs = args.count > 4 ? Array(args[4...]) : ["en-US"]
guard let doc = PDFDocument(url: URL(fileURLWithPath: args[1])) else { fail("cannot open \(args[1])") }

// render a page to a bitmap, rotation applied: about 300 dpi, the long side at most 4000 px
func render(_ page: PDFPage, _ W: CGFloat, _ H: CGFloat) -> CGImage? {
    let scale = min(300.0 / 72.0, 4000.0 / max(W, H))
    let im = page.thumbnail(of: CGSize(width: W * scale, height: H * scale), for: .cropBox)
    var r = CGRect(origin: .zero, size: im.size)
    return im.cgImage(forProposedRect: &r, context: nil, hints: nil)
}

func r1(_ v: CGFloat) -> Double { (Double(v) * 10).rounded() / 10 }

for p in max(1, first)...min(last, doc.pageCount) {
    guard let page = doc.page(at: p - 1) else { continue }
    // the crop box as displayed (rotation applied), like poppler's page size
    let box = page.bounds(for: .cropBox)
    let rot = ((page.rotation % 360) + 360) % 360
    let W = rot == 90 || rot == 270 ? box.height : box.width
    let H = rot == 90 || rot == 270 ? box.width : box.height
    var lines: [[String: Any]] = []
    if let img = render(page, W, H) {
        // a grey copy of the page: the share of dark pixels in a word's box ("ink") tells bold type
        let gw = img.width, gh = img.height
        var grey = [UInt8](repeating: 255, count: gw * gh)
        if let g = CGContext(data: &grey, width: gw, height: gh, bitsPerComponent: 8, bytesPerRow: gw,
                             space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) {
            g.draw(img, in: CGRect(x: 0, y: 0, width: gw, height: gh))
        }
        func ink(_ r: CGRect) -> Double {                       // r normalised, origin bottom left
            let x0 = max(0, Int(r.minX * CGFloat(gw))), x1 = min(gw, Int(r.maxX * CGFloat(gw)))
            let y0 = max(0, Int((1 - r.maxY) * CGFloat(gh))), y1 = min(gh, Int((1 - r.minY) * CGFloat(gh)))
            if x1 <= x0 || y1 <= y0 { return 0 }
            var dark = 0
            for y in y0..<y1 { let row = y * gw; for x in x0..<x1 where grey[row + x] < 128 { dark += 1 } }
            return Double(dark) / Double((x1 - x0) * (y1 - y0))
        }
        let req = VNRecognizeTextRequest()
        req.recognitionLevel = .accurate
        req.usesLanguageCorrection = true
        req.recognitionLanguages = langs
        do { try VNImageRequestHandler(cgImage: img, options: [:]).perform([req]) } catch { fail("Vision: \(error)") }
        // normalised (origin bottom left) -> PDF points (origin top left)
        func pt(_ r: CGRect) -> [Double] {
            [r1(r.minX * W), r1((1 - r.maxY) * H), r1(r.maxX * W), r1((1 - r.minY) * H)]
        }
        for obs in req.results ?? [] {
            guard let cand = obs.topCandidates(1).first else { continue }
            let s = cand.string
            var words: [[Any]] = []
            var i = s.startIndex
            while i < s.endIndex {                               // runs of non-space characters
                while i < s.endIndex, s[i].isWhitespace { i = s.index(after: i) }
                var j = i
                while j < s.endIndex, !s[j].isWhitespace { j = s.index(after: j) }
                if i < j, let b = try? cand.boundingBox(for: i..<j) {
                    words.append([String(s[i..<j])] + pt(b.boundingBox) + [(ink(b.boundingBox) * 1000).rounded() / 1000])
                }
                i = j
            }
            if words.isEmpty { continue }
            lines.append(["text": s, "conf": r1(CGFloat(cand.confidence)), "box": pt(obs.boundingBox), "words": words])
        }
    }
    let out: [String: Any] = ["page": p, "W": r1(W), "H": r1(H), "lines": lines]
    let data = try! JSONSerialization.data(withJSONObject: out, options: [])
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write("\n".data(using: .utf8)!)
}
