import AVFoundation
import Flutter
import ImageIO
import UniformTypeIdentifiers
import VideoToolbox

class StorageSaverPlugin: ImmichPlugin, FlutterPlugin {
  static let name = "StorageSaverPlugin"

  private static let maxSizeRatio = 0.8
  private static let maxFrameRate: Float = 60
  private static let maxPixels = 16_000_000
  private static let photoQuality = 0.85
  private static let timeLimitExtra: TimeInterval = 60
  private static let wholeClipMs: Int64 = 6000
  private static let pieceMs: Int64 = 1000
  private static let piecePositions = [0.15, 0.5, 0.85]

  private static let worker = DispatchQueue(label: "selfphotos.storage-saver")

  private struct State {
    var cancelledRuns = Set<Int64>()
    var running: (run: Int64, export: VideoExport)?
    var detached = false
  }

  private let state = Mutex(State())

  static func register(with registrar: any FlutterPluginRegistrar) {
    let instance = StorageSaverPlugin()
    let channel = FlutterMethodChannel(name: "selfphotos/storage_saver", binaryMessenger: registrar.messenger())
    registrar.addMethodCallDelegate(instance, channel: channel)
    registrar.publish(instance)
  }

  func detachFromEngine(for registrar: any FlutterPluginRegistrar) {
    detachFromEngine()
  }

  override func detachFromEngine() {
    super.detachFromEngine()
    state.withLock { state in
      state.detached = true
      state.running?.export.cancel()
    }
  }

  func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    let args = call.arguments as? [String: Any] ?? [:]
    switch call.method {
    case "shrink":
      guard let run = (args["runId"] as? NSNumber)?.int64Value,
            let input = args["inputPath"] as? String,
            let output = args["outputPath"] as? String,
            let kind = args["kind"] as? String
      else {
        result(FlutterError(code: "failed", message: "Missing arguments", details: nil))
        return
      }
      let videoBitrate = (args["videoBitrate"] as? NSNumber)?.intValue
      let videoShortSide = (args["videoShortSide"] as? NSNumber)?.intValue
      let videoBitrates = (args["videoBitrates"] as? [NSNumber])?.map(\.intValue)
      let videoMinScore = (args["videoMinScore"] as? NSNumber)?.doubleValue
      Self.worker.async {
        let value: Any
        do {
          value = self.isCancelled(run)
            ? Self.notShrunk("cancelled")
            : try self.shrink(
              run: run,
              input: URL(fileURLWithPath: input),
              output: URL(fileURLWithPath: output),
              kind: kind,
              videoBitrate: videoBitrate,
              videoShortSide: videoShortSide,
              videoBitrates: videoBitrates,
              videoMinScore: videoMinScore
            )
        } catch {
          print("StorageSaver: couldn't shrink: \(error)")
          value = FlutterError(code: "failed", message: "\(error)", details: nil)
        }
        DispatchQueue.main.async { self.completeWhenActive(for: result, with: value) }
      }
    case "cancel":
      guard let run = (args["runId"] as? NSNumber)?.int64Value else {
        result(FlutterError(code: "failed", message: "Missing arguments", details: nil))
        return
      }
      cancel(run)
      result(nil)
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  private func isCancelled(_ run: Int64) -> Bool {
    state.withLock { $0.detached || $0.cancelledRuns.contains(run) }
  }

  private func cancel(_ run: Int64) {
    state.withLock { state in
      state.cancelledRuns.insert(run)
      if let running = state.running, running.run == run {
        running.export.cancel()
      }
    }
  }

  private func shrink(
    run: Int64,
    input: URL,
    output: URL,
    kind: String,
    videoBitrate: Int?,
    videoShortSide: Int?,
    videoBitrates: [Int]?,
    videoMinScore: Double?
  ) throws -> [String: Any] {
    let reason: String?
    switch kind {
    case "video":
      guard let videoBitrate, let videoShortSide else { throw StorageSaverError("No video bitrate or size") }
      reason = try shrinkVideo(
        run: run,
        input: input,
        output: output,
        bitrate: videoBitrate,
        maxShortSide: videoShortSide,
        steps: videoBitrates,
        minScore: videoMinScore
      )
    case "photo":
      reason = try autoreleasepool { try shrinkPhoto(input: input, output: output) }
    default:
      throw StorageSaverError("Unknown kind \(kind)")
    }
    if let reason {
      try? FileManager.default.removeItem(at: output)
      return Self.notShrunk(reason)
    }
    if Double(try fileSize(output)) > Double(try fileSize(input)) * Self.maxSizeRatio {
      try? FileManager.default.removeItem(at: output)
      return Self.notShrunk("notSmaller")
    }
    return ["shrunk": true]
  }

  // Returns why the video is kept as it is, or nil once [output] is written.
  private func shrinkVideo(
    run: Int64,
    input: URL,
    output: URL,
    bitrate: Int,
    maxShortSide: Int,
    steps: [Int]?,
    minScore: Double?
  ) throws -> String? {
    let asset = AVURLAsset(url: input)
    guard let track = asset.tracks(withMediaType: .video).first else { throw StorageSaverError("No video track") }
    let facts = VideoFacts(asset: asset, track: track, fileSize: try fileSize(input))
    if facts.frameRate > Self.maxFrameRate { return "frameRate" }
    let maxLongSide = maxShortSide * 16 / 9
    let scale = min(1, Double(maxShortSide) / Double(facts.shortSide), Double(maxLongSide) / Double(facts.longSide))
    let resize = scale < 1
    if !resize && Double(facts.bitrate) <= Double(steps?.first ?? bitrate) / Self.maxSizeRatio { return "alreadySmall" }

    let size = resize ? facts.scaled(shortSide: Int((Double(facts.shortSide) * scale).rounded())) : facts.size
    let exportAt = { (bitrate: Int, output: URL, timeRange: CMTimeRange?) -> String? in
      let export = VideoExport(
        asset: asset,
        track: track,
        output: output,
        bitrate: bitrate,
        size: size,
        frameRate: facts.frameRate,
        hdr: facts.hdr,
        timeRange: timeRange,
        audio: timeRange == nil
      )
      return self.runExport(run: run, export, duration: timeRange.map { CMTimeGetSeconds($0.duration) } ?? facts.duration)
    }
    guard let steps, !steps.isEmpty, let minScore else { return exportAt(bitrate, output, nil) }
    let useful = steps.filter { Double($0) <= Double(facts.bitrate) * Self.maxSizeRatio }
    if useful.isEmpty { return "alreadySmall" }
    return try shrinkChecked(
      run: run,
      asset: asset,
      output: output,
      facts: facts,
      steps: useful,
      minScore: minScore,
      exportAt: exportAt
    )
  }

  // Encodes at the lowest of [steps] whose trial pieces look close enough to the original (the worst piece decides),
  // or at the last step. If the check can't run, it shrinks the way it did before the check.
  private func shrinkChecked(
    run: Int64,
    asset: AVURLAsset,
    output: URL,
    facts: VideoFacts,
    steps: [Int],
    minScore: Double,
    exportAt: (Int, URL, CMTimeRange?) -> String?
  ) throws -> String? {
    let durationMs = Int64(facts.duration * 1000)
    let whole = durationMs <= Self.wholeClipMs
    let pieces = whole
      ? [Self.range(startMs: 0, lengthMs: durationMs)]
      : Self.piecePositions.map { at in
        let start = min(max(Int64(Double(durationMs) * at) - Self.pieceMs / 2, 0), durationMs - Self.pieceMs)
        return Self.range(startMs: start, lengthMs: Self.pieceMs)
      }
    let folder = output.deletingLastPathComponent()
    let trials = steps.indices.map { folder.appendingPathComponent("check-\($0).\(output.pathExtension)") }
    defer { trials.forEach { try? FileManager.default.removeItem(at: $0) } }
    let cancelled = { self.isCancelled(run) }
    let reference: [[PictureCheck.Luma]]
    do {
      reference = try pieces.map {
        try PictureCheck.frames(asset: asset, start: $0.start, end: $0.end, hdr: facts.hdr, cancelled: cancelled)
      }
    } catch {
      if isCancelled(run) { return "cancelled" }
      print("StorageSaver: couldn't read the video's frames for the check: \(error)")
      return exportAt(steps[0], output, nil)
    }
    var chosen = steps.count - 1
    for (i, step) in steps.enumerated() {
      let score = scoreStep(
        run: run,
        wholeTrial: whole ? trials[i] : nil,
        folder: folder,
        pieces: pieces,
        reference: reference,
        bitrate: step,
        hdr: facts.hdr,
        exportAt: exportAt
      )
      if isCancelled(run) { return "cancelled" }
      guard let score else {
        try? FileManager.default.removeItem(at: trials[i])
        return exportAt(steps[0], output, nil)
      }
      print("StorageSaver: check at \(step) bit/s scored \(score)")
      if score >= minScore {
        chosen = i
        break
      }
    }
    if whole {
      try? FileManager.default.removeItem(at: output)
      try FileManager.default.moveItem(at: trials[chosen], to: output)
      return nil
    }
    return exportAt(steps[chosen], output, nil)
  }

  // The worst piece's score at [bitrate], or nil if a trial couldn't be made or compared.
  private func scoreStep(
    run: Int64,
    wholeTrial: URL?,
    folder: URL,
    pieces: [CMTimeRange],
    reference: [[PictureCheck.Luma]],
    bitrate: Int,
    hdr: Bool,
    exportAt: (Int, URL, CMTimeRange?) -> String?
  ) -> Double? {
    var worst = Double.greatestFiniteMagnitude
    for (k, piece) in pieces.enumerated() {
      let trial = wholeTrial ?? folder.appendingPathComponent("piece-\(k).mov")
      defer { if wholeTrial == nil { try? FileManager.default.removeItem(at: trial) } }
      if exportAt(bitrate, trial, wholeTrial == nil ? piece : nil) != nil { return nil }
      let frames: [PictureCheck.Luma]
      do {
        frames = try PictureCheck.frames(asset: AVURLAsset(url: trial), start: .zero, end: .positiveInfinity, hdr: hdr) {
          self.isCancelled(run)
        }
      } catch {
        print("StorageSaver: couldn't read a trial piece: \(error)")
        return nil
      }
      guard let score = PictureCheck.score(reference[k], frames) else { return nil }
      worst = min(worst, score)
    }
    return worst
  }

  private func runExport(run: Int64, _ export: VideoExport, duration: TimeInterval) -> String? {
    state.withLock { $0.running = (run, export) }
    defer { state.withLock { $0.running = nil } }
    if isCancelled(run) { export.cancel() }
    return export.run(timeLimit: duration * 2 + Self.timeLimitExtra)
  }

  private static func range(startMs: Int64, lengthMs: Int64) -> CMTimeRange {
    CMTimeRange(start: CMTime(value: startMs, timescale: 1000), duration: CMTime(value: lengthMs, timescale: 1000))
  }

  // Returns why the photo is kept as it is, or nil once [output] is written.
  private func shrinkPhoto(input: URL, output: URL) throws -> String? {
    guard let source = CGImageSourceCreateWithURL(input as CFURL, nil),
          let type = CGImageSourceGetType(source)
    else { return "unreadable" }
    let heic = type == UTType.heic.identifier as CFString
    let png = type == UTType.png.identifier as CFString
    guard heic || png || type == UTType.jpeg.identifier as CFString else { return "notJpegHeicOrPng" }
    let facts = PhotoFacts(source: source, extrasArePreviews: !heic && !png && MpfIndex.extrasArePreviews(input))
    if let reason = facts.skipReason(heic: heic) { return reason }
    guard var properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let width = properties[kCGImagePropertyPixelWidth] as? Int,
          let height = properties[kCGImagePropertyPixelHeight] as? Int
    else { return "unreadable" }
    if facts.hasGainMap {
      return try shrinkHdrPhoto(source: source, type: type, output: output, maxPixelSize: Self.maxPixelSize(width, height))
    }

    let image: CGImage?
    if let maxPixelSize = Self.maxPixelSize(width, height) {
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: false,
        kCGImageSourceShouldCacheImmediately: true,
        kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
      ]
      image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    } else {
      image = CGImageSourceCreateImageAtIndex(source, 0, nil)
    }
    guard let image else { return "unreadable" }
    if png && Self.hasTransparency(image) { return "transparent" }

    let outputType = png ? UTType.jpeg.identifier as CFString : type
    guard let destination = CGImageDestinationCreateWithURL(output as CFURL, outputType, 1, nil) else {
      throw StorageSaverError("Couldn't create the photo")
    }
    properties[kCGImageDestinationLossyCompressionQuality] = Self.photoQuality
    properties[kCGImagePropertyPixelWidth] = image.width
    properties[kCGImagePropertyPixelHeight] = image.height
    if var exif = properties[kCGImagePropertyExifDictionary] as? [CFString: Any] {
      exif[kCGImagePropertyExifPixelXDimension] = image.width
      exif[kCGImagePropertyExifPixelYDimension] = image.height
      properties[kCGImagePropertyExifDictionary] = exif
    }
    CGImageDestinationAddImage(destination, image, properties as CFDictionary)
    guard CGImageDestinationFinalize(destination) else { throw StorageSaverError("Couldn't encode the photo") }
    return nil
  }

  // Re-encodes a HEIC photo keeping its HDR gain map, its longest side at most [maxPixelSize] when given. Returns why
  // it's kept as it is, or nil once [output] is written.
  private func shrinkHdrPhoto(source: CGImageSource, type: CFString, output: URL, maxPixelSize: Int?) throws -> String? {
    guard let destination = CGImageDestinationCreateWithURL(output as CFURL, type, 1, nil) else {
      throw StorageSaverError("Couldn't create the photo")
    }
    var options: [CFString: Any] = [
      kCGImageDestinationLossyCompressionQuality: Self.photoQuality,
      kCGImageDestinationPreserveGainMap: true,
    ]
    if let maxPixelSize { options[kCGImageDestinationImageMaxPixelSize] = maxPixelSize }
    CGImageDestinationAddImageFromSource(destination, source, 0, options as CFDictionary)
    guard CGImageDestinationFinalize(destination) else { throw StorageSaverError("Couldn't encode the photo") }
    guard let written = CGImageSourceCreateWithURL(output as CFURL, nil), PhotoFacts(source: written).hasGainMap else {
      return "gainMapLost"
    }
    return nil
  }

  private static func hasTransparency(_ image: CGImage) -> Bool {
    switch image.alphaInfo {
    case .none, .noneSkipFirst, .noneSkipLast: return false
    default: break
    }
    let width = image.width, height = image.height
    var pixels = [UInt8](repeating: 0, count: width * height * 4)
    let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
      guard let context = CGContext(
        data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
      ) else { return false }
      context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
      return true
    }
    guard drawn else { return true }
    return stride(from: 3, to: pixels.count, by: 4).contains { pixels[$0] != 255 }
  }

  private static func maxPixelSize(_ width: Int, _ height: Int) -> Int? {
    let pixels = width * height
    guard pixels > maxPixels else { return nil }
    let scale = (Double(maxPixels) / Double(pixels)).squareRoot()
    return Int((Double(max(width, height)) * scale).rounded(.down))
  }

  private func fileSize(_ url: URL) throws -> Int64 {
    let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
    return (attributes[.size] as? NSNumber)?.int64Value ?? 0
  }

  private static func notShrunk(_ reason: String) -> [String: Any] {
    ["shrunk": false, "reason": reason]
  }
}

private struct StorageSaverError: Error, CustomStringConvertible {
  let description: String

  init(_ description: String) {
    self.description = description
  }
}

private struct VideoFacts {
  let size: CGSize
  let frameRate: Float
  let hdr: Bool
  let bitrate: Int64
  let duration: TimeInterval

  var shortSide: Int { Int(min(size.width, size.height)) }
  var longSide: Int { Int(max(size.width, size.height)) }

  init(asset: AVURLAsset, track: AVAssetTrack, fileSize: Int64) {
    size = track.naturalSize
    frameRate = track.nominalFrameRate
    let format = (track.formatDescriptions as! [CMFormatDescription]).first
    let transfer = format.flatMap {
      CMFormatDescriptionGetExtension($0, extensionKey: kCMFormatDescriptionExtension_TransferFunction) as? String
    }
    hdr = track.hasMediaCharacteristic(.containsHDRVideo)
      || transfer == kCMFormatDescriptionTransferFunction_ITU_R_2100_HLG as String
      || transfer == kCMFormatDescriptionTransferFunction_SMPTE_ST_2084_PQ as String
    let seconds = CMTimeGetSeconds(asset.duration)
    duration = seconds.isFinite ? seconds : 0
    bitrate = duration > 0 ? Int64(Double(fileSize) * 8 / duration) : Int64.max
  }

  func scaled(shortSide: Int) -> CGSize {
    let scale = Double(shortSide) / Double(min(size.width, size.height))
    return CGSize(width: Self.even(size.width * scale), height: Self.even(size.height * scale))
  }

  private static func even(_ value: Double) -> Double {
    (value / 2).rounded() * 2
  }
}

private struct PhotoFacts {
  let source: CGImageSource
  var extrasArePreviews = false

  var hasGainMap: Bool {
    if hasAuxiliaryData(kCGImageAuxiliaryDataTypeHDRGainMap) { return true }
    if #available(iOS 18, *), hasAuxiliaryData(kCGImageAuxiliaryDataTypeISOGainMap) { return true }
    return false
  }

  func skipReason(heic: Bool) -> String? {
    if hasGainMap && !heic { return "gainMap" }
    let xmp = xmpText()
    if xmp.contains("hdrgm") { return "gainMap" }
    if xmp.contains("MotionPhoto") || xmp.contains("MicroVideo") { return "motionPhoto" }
    if (CGImageSourceGetCount(source) > 1 && !extrasArePreviews)
      || ["GDepth", "GImage", "Container:Directory"].contains(where: { xmp.contains($0) })
    {
      return "depth"
    }
    return nil
  }

  private func hasAuxiliaryData(_ type: CFString) -> Bool {
    CGImageSourceCopyAuxiliaryDataInfoAtIndex(source, 0, type) != nil
  }

  private func xmpText() -> String {
    guard let metadata = CGImageSourceCopyMetadataAtIndex(source, 0, nil),
          let data = CGImageMetadataCreateXMPData(metadata, nil)
    else { return "" }
    return String(decoding: data as Data, as: UTF8.self)
  }
}

private final class VideoExport {
  private static let keyframeInterval: TimeInterval = 1

  private let asset: AVURLAsset
  private let track: AVAssetTrack
  private let output: URL
  private let bitrate: Int
  private let size: CGSize
  private let frameRate: Float
  private let hdr: Bool
  private let timeRange: CMTimeRange?
  private let audio: Bool
  private let done = DispatchSemaphore(value: 0)

  private struct State {
    var finished = false
    var failure: String?
    var reader: AVAssetReader?
  }

  private let state = Mutex(State())

  init(
    asset: AVURLAsset,
    track: AVAssetTrack,
    output: URL,
    bitrate: Int,
    size: CGSize,
    frameRate: Float,
    hdr: Bool,
    timeRange: CMTimeRange? = nil,
    audio: Bool = true
  ) {
    self.asset = asset
    self.track = track
    self.output = output
    self.bitrate = bitrate
    self.size = size
    self.frameRate = frameRate
    self.hdr = hdr
    self.timeRange = timeRange
    self.audio = audio
  }

  // Returns nil once [output] is written within [timeLimit] seconds, or why it wasn't.
  func run(timeLimit: TimeInterval) -> String? {
    do {
      try start()
    } catch {
      print("StorageSaver: couldn't start shrinking a video: \(error)")
      finish("failed: \(error)")
    }
    if done.wait(timeout: .now() + timeLimit) == .timedOut {
      finish("failed: timedOut")
      state.withLock { $0.reader }?.cancelReading()
      return "failed: timedOut"
    }
    return state.withLock { $0.failure }
  }

  func cancel() {
    finish("cancelled")
    state.withLock { $0.reader }?.cancelReading()
  }

  private func start() throws {
    if state.withLock({ $0.finished }) { return }
    try? FileManager.default.removeItem(at: output)
    let reader = try AVAssetReader(asset: asset)
    if let timeRange { reader.timeRange = timeRange }
    let writer = try AVAssetWriter(outputURL: output, fileType: output.pathExtension.lowercased() == "mp4" ? .mp4 : .mov)
    writer.metadata = metadata()

    let videoOutput = AVAssetReaderTrackOutput(track: track, outputSettings: [
      kCVPixelBufferPixelFormatTypeKey as String: hdr
        ? kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange
        : kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
    ])
    videoOutput.alwaysCopiesSampleData = false
    let videoSettings = videoSettings()
    guard writer.canApply(outputSettings: videoSettings, forMediaType: .video) else {
      throw StorageSaverError("Video settings not supported")
    }
    let videoInput = AVAssetWriterInput(mediaType: .video, outputSettings: videoSettings)
    videoInput.transform = track.preferredTransform
    videoInput.expectsMediaDataInRealTime = false
    let pairs = try [(videoOutput, videoInput)] + (audio ? audioPair(writer: writer) : [])

    for (readerOutput, writerInput) in pairs {
      guard reader.canAdd(readerOutput), writer.canAdd(writerInput) else { throw StorageSaverError("Can't add a track") }
      reader.add(readerOutput)
      writer.add(writerInput)
    }

    let cancelled = state.withLock { state in
      state.reader = reader
      return state.finished
    }
    if cancelled { return }
    guard reader.startReading() else { throw reader.error ?? StorageSaverError("Couldn't read the video") }
    guard writer.startWriting() else { throw writer.error ?? StorageSaverError("Couldn't write the video") }
    writer.startSession(atSourceTime: timeRange?.start ?? .zero)

    let group = DispatchGroup()
    for (index, (readerOutput, writerInput)) in pairs.enumerated() {
      copy(
        from: readerOutput,
        to: writerInput,
        of: writer,
        on: DispatchQueue(label: "selfphotos.storage-saver.track\(index)"),
        group: group
      )
    }
    group.notify(queue: DispatchQueue.global(qos: .utility)) {
      if self.state.withLock({ $0.finished }) {
        writer.cancelWriting()
      } else if reader.status == .failed {
        writer.cancelWriting()
        self.finish("failed: \(reader.error.map { "\($0)" } ?? "reader")")
      } else {
        writer.finishWriting {
          self.finish(writer.status == .completed ? nil : "failed: \(writer.error.map { "\($0)" } ?? "writer")")
        }
      }
    }
  }

  private func videoSettings() -> [String: Any] {
    var compression: [String: Any] = [
      AVVideoAverageBitRateKey: bitrate,
      AVVideoMaxKeyFrameIntervalDurationKey: Self.keyframeInterval,
    ]
    if frameRate > 0 {
      compression[AVVideoExpectedSourceFrameRateKey] = frameRate
    }
    if hdr {
      compression[AVVideoProfileLevelKey] = kVTProfileLevel_HEVC_Main10_AutoLevel as String
    }
    var settings: [String: Any] = [
      AVVideoCodecKey: AVVideoCodecType.hevc,
      AVVideoWidthKey: Int(size.width),
      AVVideoHeightKey: Int(size.height),
      AVVideoScalingModeKey: AVVideoScalingModeResizeAspectFill,
      AVVideoCompressionPropertiesKey: compression,
    ]
    if let colors = colorProperties() {
      settings[AVVideoColorPropertiesKey] = colors
    }
    return settings
  }

  private func colorProperties() -> [String: Any]? {
    guard let format = (track.formatDescriptions as! [CMFormatDescription]).first,
          let primaries = CMFormatDescriptionGetExtension(format, extensionKey: kCMFormatDescriptionExtension_ColorPrimaries) as? String,
          let transfer = CMFormatDescriptionGetExtension(format, extensionKey: kCMFormatDescriptionExtension_TransferFunction) as? String,
          let matrix = CMFormatDescriptionGetExtension(format, extensionKey: kCMFormatDescriptionExtension_YCbCrMatrix) as? String
    else { return nil }
    return [
      AVVideoColorPrimariesKey: primaries,
      AVVideoTransferFunctionKey: transfer,
      AVVideoYCbCrMatrixKey: matrix,
    ]
  }

  private func audioPair(writer: AVAssetWriter) throws -> [(AVAssetReaderOutput, AVAssetWriterInput)] {
    guard let audio = asset.tracks(withMediaType: .audio).first else { return [] }
    let hint = (audio.formatDescriptions as! [CMFormatDescription]).first
    let input = AVAssetWriterInput(mediaType: .audio, outputSettings: nil, sourceFormatHint: hint)
    input.expectsMediaDataInRealTime = false
    return [(AVAssetReaderTrackOutput(track: audio, outputSettings: nil), input)]
  }

  private func metadata() -> [AVMetadataItem] {
    var items = asset.metadata(forFormat: .quickTimeMetadata) + asset.metadata(forFormat: .quickTimeUserData)
    if !items.contains(where: { $0.identifier == .quickTimeMetadataCreationDate }),
       let date = asset.creationDate?.dateValue
    {
      let item = AVMutableMetadataItem()
      item.identifier = .quickTimeMetadataCreationDate
      item.value = ISO8601DateFormatter().string(from: date) as NSString
      items.append(item)
    }
    return items
  }

  private func copy(
    from readerOutput: AVAssetReaderOutput,
    to writerInput: AVAssetWriterInput,
    of writer: AVAssetWriter,
    on queue: DispatchQueue,
    group: DispatchGroup
  ) {
    group.enter()
    var copied = false
    writerInput.requestMediaDataWhenReady(on: queue) {
      while !copied && writerInput.isReadyForMoreMediaData {
        if self.state.withLock({ $0.finished }) {
          copied = true
        } else if let buffer = readerOutput.copyNextSampleBuffer() {
          if !writerInput.append(buffer) {
            self.finish("failed: \(writer.error.map { "\($0)" } ?? "writer")")
            self.state.withLock { $0.reader }?.cancelReading()
            copied = true
          }
        } else {
          copied = true
        }
        if copied {
          writerInput.markAsFinished()
          group.leave()
        }
      }
    }
  }

  private func finish(_ failure: String?) {
    let first = state.withLock { state in
      if state.finished { return false }
      state.finished = true
      state.failure = failure
      return true
    }
    if first { done.signal() }
  }
}

// MPF (CIPA DC-007): after "MPF\0" comes a TIFF header; tag 0xB002 of its first IFD lists one 16-byte entry per picture, whose first field's low 24 bits are the picture's type.
enum MpfIndex {
  private static let previewTypes: Set<UInt32> = [0x010001, 0x010002]

  static func extrasArePreviews(_ url: URL) -> Bool {
    guard let handle = try? FileHandle(forReadingFrom: url) else { return false }
    defer { try? handle.close() }
    guard let head = try? handle.read(upToCount: 1 << 20), let types = types(in: [UInt8](head)), types.count > 1 else { return false }
    return types.dropFirst().allSatisfy { previewTypes.contains($0) }
  }

  static func types(in bytes: [UInt8]) -> [UInt32]? {
    guard bytes.count > 4, bytes[0] == 0xFF, bytes[1] == 0xD8 else { return nil }
    var at = 2
    while at + 4 <= bytes.count {
      guard bytes[at] == 0xFF else { return nil }
      var marker = bytes[at + 1]
      at += 2
      while marker == 0xFF, at < bytes.count {
        marker = bytes[at]
        at += 1
      }
      if marker == 0xDA || marker == 0xD9 { return nil }
      guard at + 2 <= bytes.count else { return nil }
      let length = Int(bytes[at]) << 8 | Int(bytes[at + 1])
      let end = at + length
      guard length >= 2, end <= bytes.count else { return nil }
      let start = at + 2
      if marker == 0xE2, end - start >= 4, Array(bytes[start..<start + 4]) == [0x4D, 0x50, 0x46, 0x00] {
        return parse(Array(bytes[start..<end]))
      }
      at = end
    }
    return nil
  }

  private static func parse(_ data: [UInt8]) -> [UInt32]? {
    let base = 4
    guard data.count >= base + 8 else { return nil }
    let little = data[base] == 0x49
    func u16(_ at: Int) -> Int? {
      guard at >= 0, at + 2 <= data.count else { return nil }
      let a = Int(data[at]), b = Int(data[at + 1])
      return little ? a | b << 8 : a << 8 | b
    }
    func u32(_ at: Int) -> Int? {
      guard let low = u16(little ? at : at + 2), let high = u16(little ? at + 2 : at) else { return nil }
      return high << 16 | low
    }
    guard let first = u32(base + 4), let count = u16(base + first) else { return nil }
    let ifd = base + first
    for i in 0..<count {
      let entry = ifd + 2 + i * 12
      guard let tag = u16(entry) else { return nil }
      guard tag == 0xB002 else { continue }
      guard let length = u32(entry + 4), let value = u32(entry + 8), length > 0, length % 16 == 0 else { return nil }
      var types: [UInt32] = []
      for k in 0..<(length / 16) {
        guard let attribute = u32(base + value + k * 16) else { return nil }
        types.append(UInt32(attribute & 0xFFFFFF))
      }
      return types
    }
    return nil
  }
}
