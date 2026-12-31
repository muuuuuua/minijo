import Foundation
import CoreGraphics
import CoreImage
import ImageIO
import UniformTypeIdentifiers
import Vision

let ciContext = CIContext(options: [.useSoftwareRenderer: false])

func loadCGImage(at path: String) -> CGImage? {
    let url = URL(fileURLWithPath: path)
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    return CGImageSourceCreateImageAtIndex(src, 0, nil)
}

func savePNG(_ image: CGImage, to path: String) -> Bool {
    let url = URL(fileURLWithPath: path)
    guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        return false
    }
    CGImageDestinationAddImage(dest, image, nil)
    return CGImageDestinationFinalize(dest)
}

func cutoutWithVision(_ cgImage: CGImage, preserveNonWhiteAndInterior: Bool = false) -> CGImage? {
    if #available(macOS 14.0, *) {
        let request = VNGenerateForegroundInstanceMaskRequest()
        let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
        do {
            try handler.perform([request])
            guard let result = request.results?.first else { return nil }
            let maskBuffer = try result.generateScaledMaskForImage(forInstances: result.allInstances, from: handler)
            let inputCI = CIImage(cgImage: cgImage)
            let maskCI = CIImage(cvPixelBuffer: maskBuffer)
            guard let blend = CIFilter(name: "CIBlendWithMask") else { return nil }
            blend.setValue(inputCI, forKey: kCIInputImageKey)
            blend.setValue(CIImage.empty(), forKey: kCIInputBackgroundImageKey)
            blend.setValue(maskCI, forKey: kCIInputMaskImageKey)
            guard let outCI = blend.outputImage,
                  let visionCut = ciContext.createCGImage(outCI, from: inputCI.extent) else {
                return nil
            }
            if !preserveNonWhiteAndInterior {
                return visionCut
            }
            return refineSheetCutout(original: cgImage, visionCut: visionCut)
        } catch {
            fputs("Vision cutout error: \(error)\n", stderr)
            return nil
        }
    }
    return nil
}

/// Refines a white-background sprite sheet cell cutout by combining Apple Vision's soft hair/edge mask
/// with border flood-fill so:
/// 1. White interior props (sketchbooks, shirts, hats, eyes) are NEVER punched transparent.
/// 2. Separated colored extremities (raised feet, hands, tails) are NEVER dropped by Vision.
func refineSheetCutout(original: CGImage, visionCut: CGImage) -> CGImage? {
    let w = original.width
    let h = original.height
    guard w > 4, h > 4 else { return visionCut }

    let cs = CGColorSpaceCreateDeviceRGB()
    var origBuf = [UInt8](repeating: 0, count: w * h * 4)
    var visBuf = [UInt8](repeating: 0, count: w * h * 4)

    guard let origCtx = CGContext(
        data: &origBuf, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
        space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ), let visCtx = CGContext(
        data: &visBuf, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
        space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else {
        return visionCut
    }
    origCtx.draw(original, in: CGRect(x: 0, y: 0, width: w, height: h))
    visCtx.draw(visionCut, in: CGRect(x: 0, y: 0, width: w, height: h))

    // Sample corner background color (average of 4 corners)
    let corners = [(1, 1), (w - 2, 1), (1, h - 2), (w - 2, h - 2)]
    var bgR = 0, bgG = 0, bgB = 0
    for (cx, cy) in corners {
        let i = (cy * w + cx) * 4
        bgR += Int(origBuf[i])
        bgG += Int(origBuf[i + 1])
        bgB += Int(origBuf[i + 2])
    }
    bgR /= 4; bgG /= 4; bgB /= 4

    // Only apply white-bg refinement if the cell actually has a bright uniform background
    let isBrightBg = bgR > 225 && bgG > 225 && bgB > 225
    if !isBrightBg {
        return visionCut
    }

    @inline(__always)
    func colorDistToBg(_ idx: Int) -> Int {
        let dr = abs(Int(origBuf[idx]) - bgR)
        let dg = abs(Int(origBuf[idx + 1]) - bgG)
        let db = abs(Int(origBuf[idx + 2]) - bgB)
        return max(dr, max(dg, db))
    }

    // BFS flood-fill exterior background from all 4 borders through near-background pixels,
    // STOPPING whenever Vision already identified foreground (visA > 140) so exterior white
    // can NEVER leak into a white hat, white shirt, or white fur!
    var isExteriorBg = [Bool](repeating: false, count: w * h)
    var queue = [Int]()
    queue.reserveCapacity(w * 4 + h * 4)

    let bgThresh = 22
    @inline(__always)
    func canFlood(_ p: Int) -> Bool {
        let idx = p * 4
        return visBuf[idx + 3] <= 140 && colorDistToBg(idx) <= bgThresh
    }

    for x in 0..<w {
        for y in [0, h - 1] {
            let p = y * w + x
            if !isExteriorBg[p] && canFlood(p) {
                isExteriorBg[p] = true
                queue.append(p)
            }
        }
    }
    for y in 0..<h {
        for x in [0, w - 1] {
            let p = y * w + x
            if !isExteriorBg[p] && canFlood(p) {
                isExteriorBg[p] = true
                queue.append(p)
            }
        }
    }

    var head = 0
    while head < queue.count {
        let p = queue[head]
        head += 1
        let x = p % w
        let y = p / w
        let neighbors = [
            x > 0 ? p - 1 : -1,
            x + 1 < w ? p + 1 : -1,
            y > 0 ? p - w : -1,
            y + 1 < h ? p + w : -1,
        ]
        for np in neighbors where np >= 0 && !isExteriorBg[np] {
            if canFlood(np) {
                isExteriorBg[np] = true
                queue.append(np)
            }
        }
    }

    // Safe union of Vision + non-exterior foreground:
    // 1. Anywhere Vision has alpha > 0: keep Vision's silky anti-aliased RGBA (white hat/shirt/hair 100% intact!)
    // 2. Anywhere NOT reachable from exterior border (white sketchbook interior OR colored foot/hand Vision missed):
    //    restore solid opaque pixel from original image!
    // 3. Exterior background with Vision alpha == 0: transparent.
    var outBuf = [UInt8](repeating: 0, count: w * h * 4)
    for p in 0..<(w * h) {
        let i = p * 4
        let visA = visBuf[i + 3]
        if visA > 0 {
            outBuf[i] = visBuf[i]
            outBuf[i + 1] = visBuf[i + 1]
            outBuf[i + 2] = visBuf[i + 2]
            outBuf[i + 3] = visA
        } else if !isExteriorBg[p] {
            outBuf[i] = origBuf[i]
            outBuf[i + 1] = origBuf[i + 1]
            outBuf[i + 2] = origBuf[i + 2]
            outBuf[i + 3] = 255
        } else {
            outBuf[i] = 0
            outBuf[i + 1] = 0
            outBuf[i + 2] = 0
            outBuf[i + 3] = 0
        }
    }

    guard let outCtx = CGContext(
        data: &outBuf, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
        space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else {
        return visionCut
    }
    return outCtx.makeImage()
}

/// Finds the non-transparent bounding box of an RGBA CGImage
func findOpaqueBounds(_ img: CGImage) -> CGRect {
    let w = img.width
    let h = img.height
    var data = [UInt8](repeating: 0, count: w * h * 4)
    let cs = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: &data,
        width: w,
        height: h,
        bitsPerComponent: 8,
        bytesPerRow: w * 4,
        space: cs,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else {
        return CGRect(x: 0, y: 0, width: w, height: h)
    }
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))

    var minX = w, minY = h, maxX = 0, maxY = 0
    for y in 0..<h {
        let rowOffset = y * w * 4
        for x in 0..<w {
            if data[rowOffset + x * 4 + 3] > 20 {
                if x < minX { minX = x }
                if x > maxX { maxX = x }
                if y < minY { minY = y }
                if y > maxY { maxY = y }
            }
        }
    }
    if maxX <= minX || maxY <= minY {
        return CGRect(x: 0, y: 0, width: w, height: h)
    }
    return CGRect(x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1)
}

/// Renders an RGBA cutout neatly bottom-centered into a square canvas of `size x size`
func normalizeCell(_ cutout: CGImage, size: Int) -> CGImage? {
    let bounds = findOpaqueBounds(cutout)
    guard let cropped = cutout.cropping(to: bounds) else { return cutout }

    let cs = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil,
        width: size,
        height: size,
        bitsPerComponent: 8,
        bytesPerRow: size * 4,
        space: cs,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return nil }

    ctx.clear(CGRect(x: 0, y: 0, width: size, height: size))
    ctx.interpolationQuality = .high

    let maxDim = CGFloat(size) * 0.86
    let scale = min(maxDim / CGFloat(cropped.width), maxDim / CGFloat(cropped.height))
    let dw = CGFloat(cropped.width) * scale
    let dh = CGFloat(cropped.height) * scale
    let dx = (CGFloat(size) - dw) / 2.0
    let dy = CGFloat(size) * 0.06 // bottom-aligned in CG coordinate space (y=0 is bottom)

    ctx.draw(cropped, in: CGRect(x: dx, y: dy, width: dw, height: dh))
    return ctx.makeImage()
}

let args = CommandLine.arguments
guard args.count >= 4 else {
    fputs("Usage:\n  vision_cutout single <input> <output.png>\n  vision_cutout sheet <input> <output.png> <cols> <rows>\n", stderr)
    exit(1)
}

let mode = args[1]
let inputPath = args[2]
let outputPath = args[3]

guard let src = loadCGImage(at: inputPath) else {
    fputs("Failed to load image: \(inputPath)\n", stderr)
    exit(2)
}

if mode == "single" {
    guard let cut = cutoutWithVision(src),
          let norm = normalizeCell(cut, size: 512),
          savePNG(norm, to: outputPath) else {
        fputs("Vision single cutout failed\n", stderr)
        exit(3)
    }
    print("OK")
    exit(0)
} else if mode == "sheet" {
    let cols = args.count >= 5 ? (Int(args[4]) ?? 3) : 3
    let rows = args.count >= 6 ? (Int(args[5]) ?? 2) : 2
    let cellOut = 384
    let cellW = src.width / cols
    let cellH = src.height / rows

    let outW = cellOut * cols
    let outH = cellOut * rows
    let cs = CGColorSpaceCreateDeviceRGB()
    guard let outCtx = CGContext(
        data: nil,
        width: outW,
        height: outH,
        bitsPerComponent: 8,
        bytesPerRow: outW * 4,
        space: cs,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { exit(4) }

    outCtx.clear(CGRect(x: 0, y: 0, width: outW, height: outH))

    // Pass 1: Cut out every cell and compute the UNION bounding box in cell-local coordinates
    // (Codex hatch-pet `stable-slots` algorithm):
    // - Identical uniform scale across all frames (ZERO size popping)
    // - Preserves exact horizontal anchor (head/torso NEVER slides left-right when kicking feet or waving)
    // - Preserves natural vertical bounce (running/jumping lift stays lively)
    struct CellResult {
        let r: Int
        let c: Int
        let cropped: CGImage
        let bounds: CGRect
    }
    var cells: [CellResult] = []
    var unionMinX = CGFloat(cellW)
    var unionMinY = CGFloat(cellH)
    var unionMaxX: CGFloat = 0
    var unionMaxY: CGFloat = 0

    for r in 0..<rows {
        for c in 0..<cols {
            let rect = CGRect(x: c * cellW, y: r * cellH, width: cellW, height: cellH)
            if let cellImg = src.cropping(to: rect) {
                let cut = cutoutWithVision(cellImg, preserveNonWhiteAndInterior: true) ?? cellImg
                let bounds = findOpaqueBounds(cut)
                let cropped = cut.cropping(to: bounds) ?? cut
                unionMinX = min(unionMinX, bounds.minX)
                unionMinY = min(unionMinY, bounds.minY)
                unionMaxX = max(unionMaxX, bounds.maxX)
                unionMaxY = max(unionMaxY, bounds.maxY)
                cells.append(CellResult(r: r, c: c, cropped: cropped, bounds: bounds))
            }
        }
    }

    // Pass 2: Center the UNION box once in cellOut x cellOut, and place every frame at its exact
    // original offset inside that union box!
    let unionW = max(1, unionMaxX - unionMinX)
    let unionH = max(1, unionMaxY - unionMinY)
    let maxDim = CGFloat(cellOut) * 0.86
    let uniformScale = min(maxDim / unionW, maxDim / unionH)
    let baseX = (CGFloat(cellOut) - unionW * uniformScale) / 2.0
    let baseY = CGFloat(cellOut) * 0.05
    outCtx.interpolationQuality = .high

    for cell in cells {
        let dw = CGFloat(cell.cropped.width) * uniformScale
        let dh = CGFloat(cell.cropped.height) * uniformScale
        let dx = CGFloat(cell.c * cellOut) + baseX + (cell.bounds.minX - unionMinX) * uniformScale
        let destRowY = CGFloat((rows - 1 - cell.r) * cellOut)
        // CGContext y=0 is bottom, while bounds.maxY is distance from top of cell
        let dy = destRowY + baseY + (unionMaxY - cell.bounds.maxY) * uniformScale
        outCtx.draw(cell.cropped, in: CGRect(x: dx, y: dy, width: dw, height: dh))
    }

    guard let finalImg = outCtx.makeImage(), savePNG(finalImg, to: outputPath) else {
        fputs("Failed to save sprite sheet\n", stderr)
        exit(5)
    }
    print("OK")
    exit(0)
} else {
    fputs("Unknown mode: \(mode)\n", stderr)
    exit(1)
}
