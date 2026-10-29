// The QR code printed on the box, and a label with it: swift box-qr.swift <url> <out dir> (npm run box-qr). macOS only: CoreImage
// makes the code, CoreText sets the label's words in IBM Plex Sans Arabic (assets/fonts), and Vision reads every file back, so a file
// that does not scan as exactly <url> is never left behind.
//
//   sinko-qr.svg        the code alone, vector, for the box's artwork: black on white with its quiet zone (4 modules), 30 mm wide
//   sinko-qr.png        the same, 32 pixels a module
//   sinko-qr-label.pdf  the code with "Scan to set up Sinko" in English and Arabic and the address under it, 46 × 62 mm, fonts embedded
//   sinko-qr-label.png  the label at 600 dpi
import AppKit
import CoreImage
import CoreText
import Vision

let args = CommandLine.arguments
guard args.count == 3, let url = URL(string: args[1]), url.scheme == "https" else { print("usage: box-qr.swift <https url> <out dir>"); exit(2) }
let address = args[1]
let out = URL(fileURLWithPath: args[2], isDirectory: true)
let fonts = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("assets/fonts")
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)

func fail(_ why: String) -> Never { print("box-qr: " + why); exit(1) }

// ---- the code: level Q (a quarter of it can be scuffed or covered and it still scans), the smallest version that holds the address
let gen = CIFilter(name: "CIQRCodeGenerator")!
gen.setValue(Data(address.utf8), forKey: "inputMessage")
gen.setValue("Q", forKey: "inputCorrectionLevel")
guard let ci = gen.outputImage, let raw = CIContext().createCGImage(ci, from: ci.extent) else { fail("CoreImage made no code") }
let side = raw.width
var px = [UInt8](repeating: 255, count: side * side)
let gray = CGColorSpaceCreateDeviceGray()
px.withUnsafeMutableBytes { buf in
  let c = CGContext(data: buf.baseAddress, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side, space: gray, bitmapInfo: CGImageAlphaInfo.none.rawValue)!
  c.interpolationQuality = .none
  c.draw(raw, in: CGRect(x: 0, y: 0, width: side, height: side))
}
// CoreImage leaves a margin of its own: keep the modules only (the finder patterns reach every edge but the bottom right).
var lo = side, hi = -1
for y in 0..<side { for x in 0..<side where px[y * side + x] < 128 { lo = min(lo, x, y); hi = max(hi, x, y) } }
let n = hi - lo + 1
guard n >= 21, (n - 17) % 4 == 0 else { fail("unexpected size \(n)") }
let dark: [[Bool]] = (0..<n).map { y in (0..<n).map { x in px[(y + lo) * side + x + lo] < 128 } }
// Rows run top to bottom: the top left corner is a finder pattern (7 dark modules across), the bottom right is not.
guard (0..<7).allSatisfy({ dark[0][$0] }), !(0..<7).allSatisfy({ dark[n - 1][n - 1 - $0] }) else { fail("the code came out flipped") }
let quiet = 4, total = n + 2 * quiet
print("box-qr: \(address) → version \((n - 17) / 4), \(n)×\(n) modules, level Q, \(total) with the quiet zone")

// ---- the files
func runs() -> String {
  var d = ""
  for y in 0..<n {
    var x = 0
    while x < n {
      if !dark[y][x] { x += 1; continue }
      let start = x
      while x < n && dark[y][x] { x += 1 }
      d += "M\(start + quiet) \(y + quiet)h\(x - start)v1h-\(x - start)z"
    }
  }
  return d
}
let svg = """
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 \(total) \(total)" width="30mm" height="30mm" shape-rendering="crispEdges">\
<title>\(address)</title><rect width="\(total)" height="\(total)" fill="#fff"/><path fill="#000" d="\(runs())"/></svg>

"""
try svg.write(to: out.appendingPathComponent("sinko-qr.svg"), atomically: true, encoding: .utf8)

// The dark modules as one shape, filled once: squares filled one by one leave hairlines between them wherever they are smoothed.
func modules(_ c: CGContext, x: CGFloat, y: CGFloat, size: CGFloat) {
  let m = size / CGFloat(total)
  c.setFillColor(CGColor(gray: 1, alpha: 1))
  c.fill(CGRect(x: x, y: y, width: size, height: size))
  let shape = CGMutablePath()
  for row in 0..<n { for col in 0..<n where dark[row][col] {
    // Drawing space runs bottom to top: row 0 is the top row.
    shape.addRect(CGRect(x: x + CGFloat(col + quiet) * m, y: y + size - CGFloat(row + quiet + 1) * m, width: m, height: m))
  } }
  c.setFillColor(CGColor(gray: 0, alpha: 1))
  c.addPath(shape)
  c.fillPath()
}
func png(_ w: Int, _ h: Int, _ name: String, _ draw: (CGContext) -> Void) -> CGImage {
  let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: gray, bitmapInfo: CGImageAlphaInfo.none.rawValue)!
  c.interpolationQuality = .none
  c.setShouldAntialias(false)
  draw(c)
  let img = c.makeImage()!
  let rep = NSBitmapImageRep(cgImage: img)
  try! rep.representation(using: .png, properties: [:])!.write(to: out.appendingPathComponent(name))
  return img
}
let modulePx = 32
let qrPng = png(total * modulePx, total * modulePx, "sinko-qr.png") { modules($0, x: 0, y: 0, size: CGFloat(total * modulePx)) }

// ---- the label, in points (72 to the inch)
let mm: CGFloat = 72 / 25.4
let labelW = 46 * mm, labelH = 62 * mm, codeSide = 40 * mm
func font(_ file: String, _ size: CGFloat) -> CTFont {
  guard let d = (CTFontManagerCreateFontDescriptorsFromURL(fonts.appendingPathComponent(file) as CFURL) as? [CTFontDescriptor])?.first else { fail("no font " + file) }
  return CTFontCreateWithFontDescriptor(d, size, nil)
}
let bold = "IBMPlexSansArabic-Bold.ttf", regular = "IBMPlexSansArabic-Regular.ttf"
let words: [(String, CTFont, CGFloat)] = [  // the text, its font, and where its baseline sits, from the label's bottom
  ("Scan to set up Sinko", font(bold, 10.5), 15.2 * mm),
  ("امسح الرمز لإعداد سينكو", font(bold, 11), 9.4 * mm),
  (url.host! + url.path.replacingOccurrences(of: "/$", with: "", options: .regularExpression), font(regular, 8), 4.2 * mm),
]
func label(_ c: CGContext) {
  c.setFillColor(CGColor(gray: 1, alpha: 1))
  c.fill(CGRect(x: 0, y: 0, width: labelW, height: labelH))
  modules(c, x: (labelW - codeSide) / 2, y: labelH - codeSide - 2 * mm, size: codeSide)
  for (text, f, baseline) in words {
    let s = NSAttributedString(string: text, attributes: [NSAttributedString.Key(kCTFontAttributeName as String): f,
                                                          NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0, alpha: 1)])
    let line = CTLineCreateWithAttributedString(s)
    let width = CTLineGetTypographicBounds(line, nil, nil, nil)
    c.textPosition = CGPoint(x: (labelW - width) / 2, y: baseline)
    CTLineDraw(line, c)
  }
}
var box = CGRect(x: 0, y: 0, width: labelW, height: labelH)
let pdfURL = out.appendingPathComponent("sinko-qr-label.pdf")
guard let pdf = CGContext(pdfURL as CFURL, mediaBox: &box, [kCGPDFContextTitle: "Sinko: scan to set up", kCGPDFContextCreator: "sinko-app scripts/box-qr.swift"] as CFDictionary) else { fail("cannot write the PDF") }
pdf.beginPDFPage(nil); label(pdf); pdf.endPDFPage(); pdf.closePDF()
let dpi: CGFloat = 600
let labelPng = png(Int(labelW / 72 * dpi), Int(labelH / 72 * dpi), "sinko-qr-label.png") { c in
  c.setShouldAntialias(true)
  c.scaleBy(x: dpi / 72, y: dpi / 72)
  label(c)
}

// ---- every file read back, as a phone would: the SVG and the PDF drawn again from the files themselves, and the code small and soft
func read(_ img: CGImage, _ what: String) {
  let req = VNDetectBarcodesRequest()
  req.symbologies = [.qr]
  do { try VNImageRequestHandler(cgImage: img, options: [:]).perform([req]) } catch { fail(what + ": " + error.localizedDescription) }
  let found = (req.results ?? []).compactMap { $0.payloadStringValue }
  guard found == [address] else { fail(what + " reads as \(found), not " + address) }
  print("box-qr: \(what) reads as \(address)")
}
func drawn(_ w: Int, _ h: Int, smooth: Bool = true, _ draw: (CGContext) -> Void) -> CGImage {
  let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: gray, bitmapInfo: CGImageAlphaInfo.none.rawValue)!
  c.setFillColor(CGColor(gray: 1, alpha: 1)); c.fill(CGRect(x: 0, y: 0, width: w, height: h))
  c.interpolationQuality = smooth ? .high : .none
  draw(c)
  return c.makeImage()!
}
read(qrPng, "sinko-qr.png")
read(labelPng, "sinko-qr-label.png")
guard let svgImage = NSImage(contentsOf: out.appendingPathComponent("sinko-qr.svg")) else { fail("cannot open sinko-qr.svg") }
var svgRect = NSRect(x: 0, y: 0, width: 600, height: 600)
read(svgImage.cgImage(forProposedRect: &svgRect, context: nil, hints: nil)!, "sinko-qr.svg")
guard let page = CGPDFDocument(pdfURL as CFURL)?.page(at: 1) else { fail("cannot open the PDF") }
read(drawn(Int(labelW / 72 * 300), Int(labelH / 72 * 300)) { $0.scaleBy(x: 300 / 72, y: 300 / 72); $0.drawPDFPage(page) }, "sinko-qr-label.pdf")
// 3 pixels a module, smoothed: about what a phone sees of a 2.5 cm code from arm's length.
read(drawn(total * 3, total * 3) { $0.draw(qrPng, in: CGRect(x: 0, y: 0, width: total * 3, height: total * 3)) }, "the code at 3 pixels a module")
