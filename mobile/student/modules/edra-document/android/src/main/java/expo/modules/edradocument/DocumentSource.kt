package expo.modules.edradocument

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import java.io.File

/** Pages of an opened document. Not thread-safe: use from one worker thread, then [close]. */
interface DocumentSource {
  val pageCount: Int

  /** Height divided by width of each page. */
  fun aspect(page: Int): Float

  /** Renders [page] at [width] pixels wide (bounded by [MAX_PIXELS]). */
  fun render(page: Int, width: Int): Bitmap

  fun close()

  companion object {
    /** Bound on one page bitmap (ARGB_8888: about 16 MB). */
    const val MAX_PIXELS = 4_000_000

    /**
     * Opens the downloaded [file] as a PDF or a decodable image, using its leading bytes rather than the
     * server's content type. The file is unlinked as soon as it is open (the descriptor or bitmap keeps the
     * content), so nothing remains on disk while the document is shown. The file is deleted on failure too.
     */
    fun open(file: File): DocumentSource {
      try {
        return if (isPdf(file)) PdfSource.open(file) else ImageSource.open(file)
      } finally {
        DocumentDownloader.deleteQuietly(file)
      }
    }

    private fun isPdf(file: File): Boolean {
      val header = ByteArray(1024)
      val read = file.inputStream().use { it.read(header) }
      if (read < 5) return false
      // PDF readers accept "%PDF-" within the first kilobyte.
      val text = String(header, 0, read, Charsets.ISO_8859_1)
      return text.contains("%PDF-")
    }

    fun boundedSize(width: Int, aspect: Float): Pair<Int, Int> {
      var w = width.coerceAtLeast(1)
      var h = (w * aspect).toInt().coerceAtLeast(1)
      val pixels = w.toLong() * h
      if (pixels > MAX_PIXELS) {
        val scale = Math.sqrt(MAX_PIXELS.toDouble() / pixels)
        w = (w * scale).toInt().coerceAtLeast(1)
        h = (h * scale).toInt().coerceAtLeast(1)
      }
      return w to h
    }
  }
}

private class PdfSource(
  private val descriptor: ParcelFileDescriptor,
  private val renderer: PdfRenderer,
  private val aspects: FloatArray,
) : DocumentSource {
  override val pageCount get() = aspects.size

  override fun aspect(page: Int) = aspects[page]

  override fun render(page: Int, width: Int): Bitmap {
    val (w, h) = DocumentSource.boundedSize(width, aspects[page])
    val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    // PdfRenderer leaves unpainted areas transparent; pages are white paper.
    bitmap.eraseColor(Color.WHITE)
    val opened = renderer.openPage(page)
    try {
      opened.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
    } finally {
      opened.close()
    }
    return bitmap
  }

  override fun close() {
    try {
      renderer.close()
    } catch (ignored: Throwable) {
    }
    try {
      descriptor.close()
    } catch (ignored: Throwable) {
    }
  }

  companion object {
    fun open(file: File): DocumentSource {
      val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
      try {
        // Throws SecurityException for password-protected files and IOException for corrupt ones.
        val renderer = PdfRenderer(descriptor)
        try {
          val count = renderer.pageCount
          if (count <= 0) throw DocumentException(DocumentFailure.UNSUPPORTED)
          val aspects = FloatArray(count) { index ->
            val page = renderer.openPage(index)
            try {
              if (page.width <= 0 || page.height <= 0) 1.414f else page.height.toFloat() / page.width
            } finally {
              page.close()
            }
          }
          return PdfSource(descriptor, renderer, aspects)
        } catch (error: Throwable) {
          renderer.close()
          throw error
        }
      } catch (error: Throwable) {
        try {
          descriptor.close()
        } catch (ignored: Throwable) {
        }
        throw DocumentException(DocumentFailure.UNSUPPORTED)
      }
    }
  }
}

private class ImageSource(private var bitmap: Bitmap?) : DocumentSource {
  private val aspect = bitmap!!.height.toFloat() / bitmap!!.width

  override val pageCount = 1

  override fun aspect(page: Int) = aspect

  /** The decoded bitmap is already bounded; the view scales it. */
  override fun render(page: Int, width: Int): Bitmap = bitmap ?: throw IllegalStateException()

  override fun close() {
    bitmap = null
  }

  companion object {
    fun open(file: File): DocumentSource {
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(file.absolutePath, bounds)
      if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw DocumentException(DocumentFailure.UNSUPPORTED)
      var sample = 1
      while (bounds.outWidth.toLong() / sample * (bounds.outHeight.toLong() / sample) > DocumentSource.MAX_PIXELS) {
        sample *= 2
      }
      val options = BitmapFactory.Options().apply {
        inSampleSize = sample
        inPreferredConfig = Bitmap.Config.ARGB_8888
      }
      val bitmap = try {
        BitmapFactory.decodeFile(file.absolutePath, options)
      } catch (ignored: Throwable) {
        null
      } ?: throw DocumentException(DocumentFailure.UNSUPPORTED)
      if (bitmap.width <= 0 || bitmap.height <= 0) throw DocumentException(DocumentFailure.UNSUPPORTED)
      return ImageSource(bitmap)
    }
  }
}
