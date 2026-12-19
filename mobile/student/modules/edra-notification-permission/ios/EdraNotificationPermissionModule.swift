import ExpoModulesCore
import UserNotifications

/// Reads and requests iOS notification authorization via `UNUserNotificationCenter` without
/// registering for remote push tokens (token registration and inbox delivery belong to Phase 8).
public final class EdraNotificationPermissionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("EdraNotificationPermission")

    AsyncFunction("getStatusAsync") { () async -> String in
      await Self.readStatus()
    }

    AsyncFunction("requestAsync") { () async -> String in
      let current = await Self.readStatus()
      if current != "undetermined" {
        return current
      }
      do {
        _ = try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound])
      } catch let error as UNError where error.code == .notificationsNotAllowed {
        return "restricted"
      } catch {
        return "unavailable"
      }
      return await Self.readStatus()
    }
  }

  private static func readStatus() async -> String {
    let settings = await UNUserNotificationCenter.current().notificationSettings()
    return mapStatus(settings.authorizationStatus)
  }

  private static func mapStatus(_ status: UNAuthorizationStatus) -> String {
    switch status {
    case .authorized, .provisional, .ephemeral:
      return "granted"
    case .denied:
      return "denied"
    case .notDetermined:
      return "undetermined"
    @unknown default:
      return "restricted"
    }
  }
}
