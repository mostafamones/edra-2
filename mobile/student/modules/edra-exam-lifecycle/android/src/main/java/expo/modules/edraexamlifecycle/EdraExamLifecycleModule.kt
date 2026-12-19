package expo.modules.edraexamlifecycle

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.os.Build
import android.os.PowerManager
import android.view.WindowManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Evidence for one exam absence: whether the screen turned off (power button or timeout) or a call was active
 * (telephony or VoIP audio mode; no permission needed). It can only exempt an absence or leave it unclassified;
 * nothing here ever counts a departure. `tracked` is true only when `beginAbsence` ran for this absence, and
 * `lockDetectable` only when the screen-off receiver is registered. Also keeps the screen on while answering.
 */
class EdraExamLifecycleModule : Module() {
  @Volatile private var locked = false
  @Volatile private var call = false
  @Volatile private var tracked = false
  private var receiver: BroadcastReceiver? = null

  override fun definition() = ModuleDefinition {
    Name("EdraExamLifecycle")

    OnCreate {
      val context = appContext.reactContext ?: return@OnCreate
      val screenOff = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
          if (intent?.action == Intent.ACTION_SCREEN_OFF) locked = true
        }
      }
      val filter = IntentFilter(Intent.ACTION_SCREEN_OFF)
      val registered = runCatching {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) context.registerReceiver(screenOff, filter, Context.RECEIVER_NOT_EXPORTED)
        else context.registerReceiver(screenOff, filter)
      }.isSuccess
      receiver = if (registered) screenOff else null
    }

    OnDestroy {
      val context = appContext.reactContext
      receiver?.let { r -> runCatching { context?.unregisterReceiver(r) } }
      receiver = null
    }

    // The screen may already be off when JavaScript hears about the background transition.
    Function("beginAbsence") {
      tracked = true
      locked = !interactive()
      call = inCall()
    }

    AsyncFunction("endAbsence") {
      val result = mapOf(
        "tracked" to tracked,
        "lockDetectable" to (locked || receiver != null),
        "locked" to locked,
        "call" to (call || inCall()),
      )
      tracked = false
      locked = false
      call = false
      result
    }

    Function("setKeepAwake") { on: Boolean ->
      val activity = appContext.currentActivity ?: return@Function
      activity.runOnUiThread {
        if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      }
    }
  }

  private fun interactive(): Boolean {
    val power = appContext.reactContext?.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return true
    return power.isInteractive
  }

  private fun inCall(): Boolean {
    val audio = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
    // MODE_CALL_SCREENING (4) exists from API 30; older releases never report it.
    return audio.mode == AudioManager.MODE_IN_CALL || audio.mode == AudioManager.MODE_IN_COMMUNICATION ||
      audio.mode == AudioManager.MODE_RINGTONE || audio.mode == 4
  }
}
