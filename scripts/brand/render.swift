// Renders an SVG to a PNG with macOS's own SVG support (AppKit): swift render.swift <in.svg> <out.png> <width> <height> [opaque]
// "opaque" writes no alpha channel (the App Store refuses an app icon that has one). Used by scripts/build-icons.mts.
import AppKit
import ImageIO
import UniformTypeIdentifiers

let a = CommandLine.arguments
guard a.count >= 5, let w = Int(a[3]), let h = Int(a[4]) else { print("usage: render.swift in.svg out.png width height [opaque]"); exit(2) }
let opaque = a.count > 5 && a[5] == "opaque"
guard let img = NSImage(contentsOf: URL(fileURLWithPath: a[1])) else { print("cannot read " + a[1]); exit(1) }
var rect = NSRect(x: 0, y: 0, width: w, height: h)
guard let drawn = img.cgImage(forProposedRect: &rect, context: nil, hints: nil) else { print("cannot draw " + a[1]); exit(1) }
let space = CGColorSpace(name: CGColorSpace.sRGB)!
let info = opaque ? CGImageAlphaInfo.noneSkipLast.rawValue : CGImageAlphaInfo.premultipliedLast.rawValue
let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: info)!
if opaque { ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h)) }
ctx.interpolationQuality = .high
ctx.draw(drawn, in: CGRect(x: 0, y: 0, width: w, height: h))
let out = ctx.makeImage()!
let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: a[2]) as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(dest, out, nil)
if !CGImageDestinationFinalize(dest) { print("cannot write " + a[2]); exit(1) }
