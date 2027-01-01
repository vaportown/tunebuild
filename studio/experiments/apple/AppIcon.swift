// Generate the same three-bar mark used by the embedded editor.
// Run through build.sh with the macOS SDK, including for iOS builds.
import AppKit

let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let mac = CommandLine.arguments[2] == "macosx"
let folder = root.appending(path: mac ? "AppIcon.iconset" : "Assets.xcassets/AppIcon.appiconset")
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
func draw(_ size: Int, _ filename: String) throws {
    let alpha: CGImageAlphaInfo = mac ? .premultipliedLast : .noneSkipLast
    let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: size * 4,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: alpha.rawValue)!
    let canvas = NSGraphicsContext(cgContext: context, flipped: false)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = canvas
    defer { NSGraphicsContext.restoreGraphicsState() }
    canvas.cgContext.scaleBy(x: CGFloat(size) / 1024, y: CGFloat(size) / 1024)
    let inset: CGFloat = mac ? 100 : 0
    let rect = NSRect(x: inset, y: inset, width: 1024 - 2 * inset, height: 1024 - 2 * inset)
    let background = NSBezierPath(roundedRect: rect, xRadius: mac ? 184 : 0, yRadius: mac ? 184 : 0)
    NSGradient(starting: NSColor(srgbRed: 0.43, green: 0.92, blue: 0.78, alpha: 1),
               ending: NSColor(srgbRed: 0.25, green: 0.76, blue: 0.65, alpha: 1))!.draw(in: background, angle: -90)
    NSColor(srgbRed: 0.08, green: 0.15, blue: 0.17, alpha: 1).setFill()
    for (index, height) in [CGFloat(9),17,13].enumerated() {
        let unit = rect.width / 28
        let x = 512 + CGFloat(index - 1) * 6 * unit
        let bar = NSRect(x: x - 1.5 * unit, y: 512 - height * unit / 2, width: 3 * unit, height: height * unit)
        NSBezierPath(roundedRect: bar, xRadius: 1.5 * unit, yRadius: 1.5 * unit).fill()
    }
    let pixels = NSBitmapImageRep(cgImage: context.makeImage()!)
    try pixels.representation(using: .png, properties: [:])!.write(to: folder.appending(path: filename))
}
if mac {
    for width in [16, 32, 128, 256, 512] {
        try draw(width, "icon_\(width)x\(width).png")
        try draw(width * 2, "icon_\(width)x\(width)@2x.png")
    }
} else {
    try draw(1024, "Icon.png")
    let contents = """
        {"images":[{"filename":"Icon.png","idiom":"universal","platform":"ios","size":"1024x1024"}],
         "info":{"author":"xcode","version":1}}
        """
    try contents.write(to: folder.appending(path: "Contents.json"), atomically: true, encoding: .utf8)
}
