package expo.modules.edradocument

import java.io.File
import java.io.IOException
import java.util.Collections
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.CookieJar
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request

/** Failure categories reported to JavaScript. They never contain the URL or response details. */
enum class DocumentFailure(val code: String) {
  INVALID("invalid"),
  NETWORK("network"),
  HTTP("http"),
  TOO_LARGE("tooLarge"),
  UNSUPPORTED("unsupported"),
}

class DocumentException(val failure: DocumentFailure) : Exception(failure.code)

/**
 * Downloads one signed document into a private temporary file under the app's cache directory.
 *
 * A dedicated OkHttp client (never React Native's shared one) sends no cookies, stores none, follows no
 * redirects, uses no HTTP cache and only speaks HTTPS. Bodies over [MAX_BYTES] are rejected before or while
 * streaming. The caller owns the returned file and must delete it; [cancel] aborts the transfer and deletes
 * any partial file.
 */
class DocumentDownloader(private val cacheRoot: File) {
  @Volatile private var call: Call? = null
  @Volatile private var cancelled = false

  /** Blocking. Call off the main thread. */
  fun download(url: String): File {
    val httpUrl = url.toHttpUrlOrNull()
    if (httpUrl == null || !httpUrl.isHttps || httpUrl.username.isNotEmpty() || httpUrl.password.isNotEmpty()) {
      throw DocumentException(DocumentFailure.INVALID)
    }
    val request = Request.Builder()
      .url(httpUrl)
      .get()
      .header("Accept", "application/pdf, image/*")
      .header("Cache-Control", "no-store")
      .build()

    val file = createFile()
    try {
      val newCall = client.newCall(request)
      call = newCall
      if (cancelled) newCall.cancel()
      newCall.execute().use { response ->
        // No redirects are followed, so any 3xx lands here as a failure.
        if (response.code != 200) throw DocumentException(DocumentFailure.HTTP)
        val body = response.body ?: throw DocumentException(DocumentFailure.HTTP)
        val declared = body.contentLength()
        if (declared > MAX_BYTES) throw DocumentException(DocumentFailure.TOO_LARGE)
        body.byteStream().use { input ->
          file.outputStream().use { output ->
            val buffer = ByteArray(64 * 1024)
            var total = 0L
            while (true) {
              val read = input.read(buffer)
              if (read < 0) break
              total += read
              if (total > MAX_BYTES) throw DocumentException(DocumentFailure.TOO_LARGE)
              output.write(buffer, 0, read)
            }
            if (total == 0L) throw DocumentException(DocumentFailure.UNSUPPORTED)
          }
        }
      }
      if (cancelled) throw IOException("cancelled")
      return file
    } catch (error: DocumentException) {
      deleteQuietly(file)
      throw error
    } catch (error: Throwable) {
      deleteQuietly(file)
      // Drop the original exception: OkHttp messages can include the request URL.
      throw DocumentException(DocumentFailure.NETWORK)
    } finally {
      call = null
    }
  }

  /** Safe from any thread. */
  fun cancel() {
    cancelled = true
    call?.cancel()
  }

  private fun createFile(): File {
    val dir = directory(cacheRoot)
    if (!dir.isDirectory && !dir.mkdirs()) throw DocumentException(DocumentFailure.NETWORK)
    val file = File.createTempFile("doc", ".tmp", dir)
    active.add(file.absolutePath)
    return file
  }

  companion object {
    const val MAX_BYTES: Long = 25L * 1024 * 1024

    private val active: MutableSet<String> = Collections.synchronizedSet(HashSet())

    private val client: OkHttpClient by lazy {
      OkHttpClient.Builder()
        .cookieJar(CookieJar.NO_COOKIES)
        .cache(null)
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .callTimeout(120, TimeUnit.SECONDS)
        .build()
    }

    private fun directory(cacheRoot: File) = File(cacheRoot, "edra-document")

    /** Deletes [file] and forgets it. Never throws. */
    fun deleteQuietly(file: File?) {
      if (file == null) return
      active.remove(file.absolutePath)
      try {
        file.delete()
      } catch (ignored: Throwable) {
      }
    }

    /** Removes files left by a crashed or killed process. Files of live downloads are kept. */
    fun sweep(cacheRoot: File) {
      try {
        directory(cacheRoot).listFiles()?.forEach { file ->
          if (!active.contains(file.absolutePath)) file.delete()
        }
      } catch (ignored: Throwable) {
      }
    }
  }
}
