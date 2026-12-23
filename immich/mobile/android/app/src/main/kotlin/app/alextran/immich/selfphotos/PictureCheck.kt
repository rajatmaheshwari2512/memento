package app.alextran.immich.selfphotos

import android.graphics.ImageFormat
import android.media.Image
import android.media.ImageReader
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.os.Build
import android.os.SystemClock
import kotlin.math.abs

object PictureCheck {
  private const val WIDTH = 480
  private const val EVERY = 10
  private const val IMAGE_WAIT_MS = 500L
  private const val DECODE_LIMIT_MS = 60_000L

  class Luma(val w: Int, val h: Int, val y: ByteArray)

  // Every tenth frame shown in [startUs, endUs), decoded by the hardware decoder and kept as brightness at 480 pixels wide.
  fun frames(source: (MediaExtractor) -> Unit, startUs: Long, endUs: Long, hdr: Boolean, cancelled: () -> Boolean): List<Luma> {
    val extractor = MediaExtractor()
    var decoder: MediaCodec? = null
    var reader: ImageReader? = null
    try {
      source(extractor)
      val track = (0 until extractor.trackCount).first { extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true }
      extractor.selectTrack(track)
      val format = extractor.getTrackFormat(track)
      val imageFormat = if (hdr && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) ImageFormat.YCBCR_P010 else ImageFormat.YUV_420_888
      reader = ImageReader.newInstance(format.getInteger(MediaFormat.KEY_WIDTH), format.getInteger(MediaFormat.KEY_HEIGHT), imageFormat, 3)
      decoder = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
      decoder.configure(format, reader.surface, null, 0)
      decoder.start()
      extractor.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
      val frames = ArrayList<Luma>()
      val info = MediaCodec.BufferInfo()
      var shown = 0
      var inputDone = false
      val deadline = SystemClock.elapsedRealtime() + DECODE_LIMIT_MS
      while (true) {
        if (SystemClock.elapsedRealtime() > deadline) error("Decoding took too long")
        if (cancelled()) error("Cancelled")
        if (!inputDone) {
          val inIndex = decoder.dequeueInputBuffer(5_000)
          if (inIndex >= 0) {
            val size = extractor.readSampleData(decoder.getInputBuffer(inIndex)!!, 0)
            if (size < 0 || extractor.sampleTime >= endUs) {
              decoder.queueInputBuffer(inIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputDone = true
            } else {
              decoder.queueInputBuffer(inIndex, 0, size, extractor.sampleTime, 0)
              extractor.advance()
            }
          }
        }
        val outIndex = decoder.dequeueOutputBuffer(info, 5_000)
        if (outIndex < 0) continue
        val inRange = info.size > 0 && info.presentationTimeUs >= startUs && info.presentationTimeUs < endUs
        val keep = inRange && shown % EVERY == 0
        if (inRange) shown++
        decoder.releaseOutputBuffer(outIndex, keep)
        if (keep) {
          val image = nextImage(reader) ?: error("No frame from the decoder")
          image.use { frames.add(lumaOf(it)) }
        }
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return frames
      }
    } finally {
      decoder?.let {
        runCatching { it.stop() }
        it.release()
      }
      reader?.close()
      extractor.release()
    }
  }

  // The average likeness of matching frames (1 is identical), or null if there's nothing to compare or the frames aren't the same shape (a resize can round the height by a pixel or two).
  fun score(reference: List<Luma>, trial: List<Luma>): Double? {
    val count = minOf(reference.size, trial.size)
    if (count == 0) return null
    if (reference[0].w != trial[0].w || abs(reference[0].h - trial[0].h) > 2) return null
    return (0 until count).map { ssim(reference[it], trial[it]) }.average()
  }

  fun isHdr(format: MediaFormat): Boolean =
    format.containsKey(MediaFormat.KEY_COLOR_TRANSFER) &&
      format.getInteger(MediaFormat.KEY_COLOR_TRANSFER) in setOf(MediaFormat.COLOR_TRANSFER_ST2084, MediaFormat.COLOR_TRANSFER_HLG)

  private fun nextImage(reader: ImageReader): Image? {
    val until = SystemClock.elapsedRealtime() + IMAGE_WAIT_MS
    while (SystemClock.elapsedRealtime() < until) {
      reader.acquireNextImage()?.let { return it }
      Thread.sleep(1)
    }
    return null
  }

  private fun lumaOf(image: Image): Luma {
    val plane = image.planes[0]
    val buffer = plane.buffer
    val width = image.width
    val height = image.height
    val rowStride = plane.rowStride
    val h = Math.round(WIDTH.toFloat() * height / width)
    val highByte = if (image.format == ImageFormat.YCBCR_P010) 1 else 0
    val columns = IntArray(WIDTH) { ((it * width) / WIDTH) * plane.pixelStride + highByte }
    val row = ByteArray(rowStride)
    val out = ByteArray(WIDTH * h)
    for (y in 0 until h) {
      buffer.position(((y * height) / h) * rowStride)
      buffer.get(row, 0, minOf(rowStride, buffer.remaining()))
      val base = y * WIDTH
      for (x in 0 until WIDTH) out[base + x] = row[columns[x]]
    }
    return Luma(WIDTH, h, out)
  }

  private fun ssim(a: Luma, b: Luma): Double {
    val w = minOf(a.w, b.w)
    val h = minOf(a.h, b.h)
    val c1 = (0.01 * 255) * (0.01 * 255)
    val c2 = (0.03 * 255) * (0.03 * 255)
    var total = 0.0
    var n = 0
    var y = 0
    while (y + 8 <= h) {
      var x = 0
      while (x + 8 <= w) {
        var ma = 0.0
        var mb = 0.0
        for (j in 0 until 8) for (i in 0 until 8) {
          ma += (a.y[(y + j) * a.w + x + i].toInt() and 255)
          mb += (b.y[(y + j) * b.w + x + i].toInt() and 255)
        }
        ma /= 64
        mb /= 64
        var va = 0.0
        var vb = 0.0
        var cov = 0.0
        for (j in 0 until 8) for (i in 0 until 8) {
          val da = (a.y[(y + j) * a.w + x + i].toInt() and 255) - ma
          val db = (b.y[(y + j) * b.w + x + i].toInt() and 255) - mb
          va += da * da
          vb += db * db
          cov += da * db
        }
        va /= 63
        vb /= 63
        cov /= 63
        total += ((2 * ma * mb + c1) * (2 * cov + c2)) / ((ma * ma + mb * mb + c1) * (va + vb + c2))
        n++
        x += 8
      }
      y += 8
    }
    return if (n == 0) 1.0 else total / n
  }
}
