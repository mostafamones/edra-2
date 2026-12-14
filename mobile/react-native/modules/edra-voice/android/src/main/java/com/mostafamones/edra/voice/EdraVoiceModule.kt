package com.mostafamones.edra.voice

import android.media.MediaRecorder
import android.os.Build
import android.os.SystemClock
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID

/**
 * Voice notes for concern messages: Opus in Ogg (Android 10+), the only voice format the server accepts besides WebM.
 * Records into the app cache only; JS deletes the file after sending or discarding. One recording at a time.
 */
class EdraVoiceModule : Module() {
  @Volatile private var recorder: MediaRecorder? = null
  private var file: File? = null
  private var startedAt = 0L
  /** Set when MediaRecorder stopped itself at the maximum duration (the file is complete; stop() must not throw it away). */
  @Volatile private var endedAt = 0L

  override fun definition() = ModuleDefinition {
    Name("EdraVoice")

    Function("isSupported") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q }

    AsyncFunction("start") { maxSeconds: Int ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) throw CodedException("UNSUPPORTED", "Voice notes need Android 10 or later.", null)
      discard()
      val context = appContext.reactContext ?: throw CodedException("NO_CONTEXT", "No context.", null)
      val dir = File(context.cacheDir, "voice-notes").apply { mkdirs() }
      val target = File(dir, "${UUID.randomUUID()}.ogg")
      val r = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()
      try {
        r.setAudioSource(MediaRecorder.AudioSource.MIC)
        r.setOutputFormat(MediaRecorder.OutputFormat.OGG)
        r.setAudioEncoder(MediaRecorder.AudioEncoder.OPUS)
        r.setAudioChannels(1)
        r.setAudioSamplingRate(48000)
        r.setAudioEncodingBitRate(32000)
        r.setMaxDuration(maxSeconds * 1000)
        r.setOutputFile(target.absolutePath)
        r.setOnInfoListener { _, what, _ ->
          if (recorder === r && what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) endedAt = SystemClock.elapsedRealtime()
        }
        r.prepare()
        r.start()
      } catch (e: Exception) {
        r.release()
        target.delete()
        throw CodedException("START_FAILED", "Couldn't start recording.", e)
      }
      recorder = r
      file = target
      startedAt = SystemClock.elapsedRealtime()
      endedAt = 0L
      "file://${target.absolutePath}"
    }

    /** 0…1 input level since the last call (for the live meter). */
    Function("level") {
      val amplitude = try { recorder?.maxAmplitude ?: 0 } catch (e: Exception) { 0 }
      amplitude / 32767.0
    }

    Function("elapsed") {
      if (recorder == null) 0.0 else ((if (endedAt > 0) endedAt else SystemClock.elapsedRealtime()) - startedAt) / 1000.0
    }

    /** True once MediaRecorder reached the maximum duration and stopped on its own. */
    Function("reachedLimit") { recorder != null && endedAt > 0 }

    /** Finishes the file; returns its uri and bytes, or null when nothing usable was recorded. */
    AsyncFunction("stop") {
      val r = recorder ?: return@AsyncFunction null
      val target = file
      recorder = null
      file = null
      // After the automatic stop at the maximum duration the file is already finished.
      val ok = endedAt > 0 || try { r.stop(); true } catch (e: Exception) { false }
      endedAt = 0L
      r.release()
      if (!ok || target == null || !target.exists() || target.length() == 0L) {
        target?.delete()
        return@AsyncFunction null
      }
      mapOf("uri" to "file://${target.absolutePath}", "bytes" to target.length().toDouble())
    }

    AsyncFunction("discard") { discard() }

    OnDestroy { discard() }
  }

  private fun discard() {
    recorder?.let { r ->
      try { r.stop() } catch (_: Exception) {}
      r.release()
    }
    recorder = null
    endedAt = 0L
    file?.delete()
    file = null
  }
}
