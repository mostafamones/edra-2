package expo.modules.edranotificationpermission

import android.app.NotificationManager
import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads app-level Android notification state via `NotificationManager.areNotificationsEnabled()`
 * (available since API 24, matching the app's `minSdk`) without registering for remote push tokens
 * or prompting for runtime permissions. Used for Android below API 33 where `POST_NOTIFICATIONS`
 * does not exist; Android 13+ runtime prompts stay in `PermissionsAndroid`.
 */
class EdraNotificationPermissionModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("EdraNotificationPermission")

    AsyncFunction("getStatusAsync") {
      readStatus()
    }

    // Android has no runtime notification prompt below API 33; return the current status without
    // prompting. Android 13+ requests POST_NOTIFICATIONS through PermissionsAndroid.
    AsyncFunction("requestAsync") {
      readStatus()
    }
  }

  private fun readStatus(): String {
    val context = appContext.reactContext ?: return "unavailable"
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      ?: return "unavailable"
    val enabled = runCatching { manager.areNotificationsEnabled() }.getOrNull() ?: return "unavailable"
    return if (enabled) "granted" else "denied"
  }
}
