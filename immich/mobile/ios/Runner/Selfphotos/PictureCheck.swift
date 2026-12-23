import AVFoundation

enum PictureCheck {
  private static let width = 480
  private static let every = 10
  private static let decodeLimit: TimeInterval = 60

  struct Luma {
    let w: Int
    let h: Int
    let y: [UInt8]
  }

  // Every tenth frame shown in [start, end), kept as brightness at 480 pixels wide. HDR is decoded as 10-bit and
  // keeps the high byte of each sample.
  static func frames(asset: AVAsset, start: CMTime, end: CMTime, hdr: Bool, cancelled: () -> Bool) throws -> [Luma] {
    guard let track = asset.tracks(withMediaType: .video).first else { throw PictureCheckError("No video track") }
    let reader = try AVAssetReader(asset: asset)
    defer { reader.cancelReading() }
    if end.isValid && !end.isPositiveInfinity {
      reader.timeRange = CMTimeRange(start: start, end: end)
    }
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
      kCVPixelBufferPixelFormatTypeKey as String: hdr
        ? kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange
        : kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
    ])
    output.alwaysCopiesSampleData = false
    guard reader.canAdd(output) else { throw PictureCheckError("Can't read the video") }
    reader.add(output)
    guard reader.startReading() else { throw reader.error ?? PictureCheckError("Couldn't read the video") }
    let deadline = Date().addingTimeInterval(decodeLimit)
    var frames: [Luma] = []
    var shown = 0
    while true {
      if Date() > deadline { throw PictureCheckError("Decoding took too long") }
      if cancelled() { throw PictureCheckError("Cancelled") }
      let more = try autoreleasepool { () throws -> Bool in
        guard let buffer = output.copyNextSampleBuffer() else { return false }
        guard let image = CMSampleBufferGetImageBuffer(buffer) else { return true }
        let time = CMSampleBufferGetPresentationTimeStamp(buffer)
        guard time >= start && time < end else { return true }
        if shown % every == 0 { frames.append(try lumaOf(image, hdr: hdr)) }
        shown += 1
        return true
      }
      if !more { break }
    }
    if reader.status == .failed { throw reader.error ?? PictureCheckError("Couldn't read the video") }
    return frames
  }

  // The average likeness of matching frames (1 is identical), or nil if there's nothing to compare or the frames
  // aren't the same shape (a resize can round the height by a pixel or two).
  static func score(_ reference: [Luma], _ trial: [Luma]) -> Double? {
    let count = min(reference.count, trial.count)
    if count == 0 { return nil }
    if reference[0].w != trial[0].w || abs(reference[0].h - trial[0].h) > 2 { return nil }
    return (0..<count).map { ssim(reference[$0], trial[$0]) }.reduce(0, +) / Double(count)
  }

  private static func lumaOf(_ image: CVPixelBuffer, hdr: Bool) throws -> Luma {
    CVPixelBufferLockBaseAddress(image, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(image, .readOnly) }
    let width = CVPixelBufferGetWidthOfPlane(image, 0)
    let height = CVPixelBufferGetHeightOfPlane(image, 0)
    let rowStride = CVPixelBufferGetBytesPerRowOfPlane(image, 0)
    guard width > 0, let plane = CVPixelBufferGetBaseAddressOfPlane(image, 0) else {
      throw PictureCheckError("No frame from the decoder")
    }
    let base = plane.assumingMemoryBound(to: UInt8.self)
    let h = Int((Float(Self.width) * Float(height) / Float(width)).rounded())
    let columns = (0..<Self.width).map { hdr ? ($0 * width / Self.width) * 2 + 1 : $0 * width / Self.width }
    var out = [UInt8](repeating: 0, count: Self.width * h)
    for y in 0..<h {
      let row = base + (y * height / h) * rowStride
      let start = y * Self.width
      for x in 0..<Self.width { out[start + x] = row[columns[x]] }
    }
    return Luma(w: Self.width, h: h, y: out)
  }

  private static func ssim(_ a: Luma, _ b: Luma) -> Double {
    let w = min(a.w, b.w)
    let h = min(a.h, b.h)
    let c1 = (0.01 * 255) * (0.01 * 255)
    let c2 = (0.03 * 255) * (0.03 * 255)
    var total = 0.0
    var n = 0
    var y = 0
    while y + 8 <= h {
      var x = 0
      while x + 8 <= w {
        var ma = 0.0
        var mb = 0.0
        for j in 0..<8 {
          for i in 0..<8 {
            ma += Double(a.y[(y + j) * a.w + x + i])
            mb += Double(b.y[(y + j) * b.w + x + i])
          }
        }
        ma /= 64
        mb /= 64
        var va = 0.0
        var vb = 0.0
        var cov = 0.0
        for j in 0..<8 {
          for i in 0..<8 {
            let da = Double(a.y[(y + j) * a.w + x + i]) - ma
            let db = Double(b.y[(y + j) * b.w + x + i]) - mb
            va += da * da
            vb += db * db
            cov += da * db
          }
        }
        va /= 63
        vb /= 63
        cov /= 63
        total += ((2 * ma * mb + c1) * (2 * cov + c2)) / ((ma * ma + mb * mb + c1) * (va + vb + c2))
        n += 1
        x += 8
      }
      y += 8
    }
    return n == 0 ? 1 : total / Double(n)
  }
}

private struct PictureCheckError: Error, CustomStringConvertible {
  let description: String

  init(_ description: String) {
    self.description = description
  }
}
