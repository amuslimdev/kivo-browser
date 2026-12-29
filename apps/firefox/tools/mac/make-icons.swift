// أيقونات Kivo للماك: مالك بالعدسة (نفس أيقونة Windows) على مربع macOS المدوّر، عشان macOS 26 بيحط أي أيقونة
// مش بالشكل ده جوه مربع رمادي. الناتج في apps/firefox/branding/kivo-mac، و sync.sh بيحطه في branding/kivo.
//
//   swift apps/firefox/tools/mac/make-icons.swift [icon.png] [out-dir]
//
// firefox.icns للبرنامج، و document.icns للملفات (html و pdf)، و disk.icns للـ dmg، و Assets.car (تحت). ومعاهم
// preview.png للمراجعة.

import AppKit
import Foundation

let script = URL(fileURLWithPath: CommandLine.arguments[0]).deletingLastPathComponent()
let repo = script.appendingPathComponent("../../../..").standardizedFileURL
let args = CommandLine.arguments.dropFirst()
let iconPath = args.first ?? repo.appendingPathComponent("docs/art/app-icon/2026-11-05/malek-magnifier-v2.png").path
let outDir = URL(fileURLWithPath: args.dropFirst().first ?? repo.appendingPathComponent("apps/firefox/branding/kivo-mac").path)

guard let art = NSImage(contentsOfFile: iconPath),
      let artImage = art.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    fatalError("can't read \(iconPath)")
}

// شبكة أيقونات macOS: لوحة 1024، والمربع 824 في النص، وركنه 185.
func drawIcon(_ size: Int) -> CGImage {
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.interpolationQuality = .high
    let s = CGFloat(size) / 1024
    let box = CGRect(x: 100 * s, y: 100 * s, width: 824 * s, height: 824 * s)
    let shape = CGPath(roundedRect: box, cornerWidth: 185 * s, cornerHeight: 185 * s, transform: nil)

    // ظل خفيف تحت المربع زي أيقونات Apple.
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -10 * s), blur: 20 * s, color: CGColor(gray: 0, alpha: 0.28))
    ctx.addPath(shape)
    ctx.setFillColor(CGColor(srgbRed: 0.06, green: 0.13, blue: 0.32, alpha: 1))
    ctx.fillPath()
    ctx.restoreGState()

    // تدرّج كحلي، لون بلاطة Kivo في Start بتاع Windows (#102052) لتحت.
    ctx.saveGState()
    ctx.addPath(shape)
    ctx.clip()
    let gradient = CGGradient(colorsSpace: space, colors: [
        CGColor(srgbRed: 0x2a / 255, green: 0x4a / 255, blue: 0x9a / 255, alpha: 1),
        CGColor(srgbRed: 0x10 / 255, green: 0x20 / 255, blue: 0x52 / 255, alpha: 1),
    ] as CFArray, locations: [0, 1])!
    ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: box.maxY), end: CGPoint(x: 0, y: box.minY), options: [])
    ctx.restoreGState()

    let inset: CGFloat = 60 * s
    ctx.draw(artImage, in: box.insetBy(dx: inset, dy: inset))
    return ctx.makeImage()!
}

func png(_ image: CGImage, _ url: URL) {
    let rep = NSBitmapImageRep(cgImage: image)
    try! rep.representation(using: .png, properties: [:])!.write(to: url)
}

let fm = FileManager.default
try! fm.createDirectory(at: outDir, withIntermediateDirectories: true)
let iconset = fm.temporaryDirectory.appendingPathComponent("kivo-\(ProcessInfo.processInfo.processIdentifier).iconset")
try? fm.removeItem(at: iconset)
try! fm.createDirectory(at: iconset, withIntermediateDirectories: true)
for base in [16, 32, 128, 256, 512] {
    png(drawIcon(base), iconset.appendingPathComponent("icon_\(base)x\(base).png"))
    png(drawIcon(base * 2), iconset.appendingPathComponent("icon_\(base)x\(base)@2x.png"))
}

func run(_ tool: String, _ arguments: [String]) {
    let task = Process()
    task.executableURL = URL(fileURLWithPath: tool)
    task.arguments = arguments
    try! task.run()
    task.waitUntilExit()
    if task.terminationStatus != 0 { fatalError("\(tool) \(arguments.joined(separator: " ")) failed") }
}

for name in ["firefox", "document", "disk"] {
    run("/usr/bin/iconutil", ["-c", "icns", iconset.path, "-o", outDir.appendingPathComponent("\(name).icns").path])
}

// Assets.car: Info.plist بتاع Firefox فيه CFBundleIconName = AppIcon، و macOS الجديد بياخد الأيقونة منه قبل
// firefox.icns، و browser/app/moz.build بيطلبه من الـ branding. بيتعمل بـ actool بتاع Xcode من نفس الصور.
let catalog = fm.temporaryDirectory.appendingPathComponent("kivo-\(ProcessInfo.processInfo.processIdentifier).xcassets")
let appIcon = catalog.appendingPathComponent("AppIcon.appiconset")
try? fm.removeItem(at: catalog)
try! fm.createDirectory(at: appIcon, withIntermediateDirectories: true)
try! #"{ "info": { "author": "xcode", "version": 1 } }"#.write(to: catalog.appendingPathComponent("Contents.json"), atomically: true, encoding: .utf8)
var images: [String] = []
for base in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let file = scale == 1 ? "icon_\(base)x\(base).png" : "icon_\(base)x\(base)@2x.png"
        try! fm.copyItem(at: iconset.appendingPathComponent(file), to: appIcon.appendingPathComponent(file))
        images.append(#"{ "idiom": "mac", "size": "\#(base)x\#(base)", "scale": "\#(scale)x", "filename": "\#(file)" }"#)
    }
}
try! "{ \"images\": [\n\(images.joined(separator: ",\n"))\n], \"info\": { \"author\": \"xcode\", \"version\": 1 } }\n"
    .write(to: appIcon.appendingPathComponent("Contents.json"), atomically: true, encoding: .utf8)
let compiled = fm.temporaryDirectory.appendingPathComponent("kivo-\(ProcessInfo.processInfo.processIdentifier)-car")
try? fm.removeItem(at: compiled)
try! fm.createDirectory(at: compiled, withIntermediateDirectories: true)
run("/usr/bin/xcrun", ["actool", catalog.path, "--compile", compiled.path, "--platform", "macosx",
                       "--minimum-deployment-target", "10.15", "--app-icon", "AppIcon",
                       "--output-partial-info-plist", compiled.appendingPathComponent("partial.plist").path])
let car = outDir.appendingPathComponent("Assets.car")
try? fm.removeItem(at: car)
try! fm.copyItem(at: compiled.appendingPathComponent("Assets.car"), to: car)

png(drawIcon(256), outDir.appendingPathComponent("preview.png"))
for dir in [iconset, catalog, compiled] { try? fm.removeItem(at: dir) }
print("icons: \(outDir.path)")
