import { getItem, setItem } from 'expo-secure-store'
import { requireOptionalNativeModule } from 'expo-modules-core'
import { Linking, Platform } from 'react-native'
import type { DeviceIdStore, NativeToken, PushPermission, TokenSource } from './push.ts'

// `expo-notifications` on the device. Its modules throw on import when the native code is missing (a development
// build made before it was added), so it is required lazily and only when every module it needs is present: such a
// build reports `unavailable` and offers no push controls.

type Notifications = typeof import('expo-notifications')

const MODULES = ['ExpoPushTokenManager', 'ExpoNotificationPermissionsModule', 'ExpoNotificationsEmitter', 'ExpoNotificationsHandlerModule']

let loaded: Notifications | null | undefined

function notifications(): Notifications | null {
  if (loaded !== undefined) return loaded
  loaded = null
  if (MODULES.every((name) => !!requireOptionalNativeModule(name))) {
    try {
      loaded = require('expo-notifications') as Notifications
    } catch {
      loaded = null
    }
  }
  return loaded
}

export const ANDROID_CHANNEL = 'edra-staff-default'

function permissionOf(result: { status?: string; granted?: boolean; ios?: { status?: number } } | null | undefined): PushPermission {
  if (!result) return 'unavailable'
  // iOS provisional (3) and ephemeral (4) authorizations deliver quietly; treat them as allowed.
  if (result.granted || result.ios?.status === 3 || result.ios?.status === 4) return 'granted'
  if (result.status === 'denied') return 'denied'
  if (result.status === 'undetermined') return 'undetermined'
  return 'unavailable'
}

export const nativePush = {
  available: () => notifications() !== null,

  async permission(): Promise<PushPermission> {
    const module = notifications()
    if (!module) return 'unavailable'
    try {
      return permissionOf(await module.getPermissionsAsync())
    } catch {
      return 'unavailable'
    }
  },

  /** The system prompt; asked only from Settings > Notifications. */
  async request(): Promise<PushPermission> {
    const module = notifications()
    if (!module) return 'unavailable'
    try {
      if (Platform.OS === 'android') {
        // Android 13+ asks only once a channel exists.
        await module.setNotificationChannelAsync(ANDROID_CHANNEL, { name: 'Edra', importance: module.AndroidImportance.DEFAULT }).catch(() => {})
      }
      return permissionOf(await module.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } }))
    } catch {
      return 'unavailable'
    }
  },

  openSettings: () => void Linking.openSettings().catch(() => {}),

  /** Banners while the app is open, and the Android channel. */
  configure() {
    const module = notifications()
    if (!module) return
    try {
      module.setNotificationHandler({
        handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
      })
    } catch {}
    if (Platform.OS === 'android') {
      void module.setNotificationChannelAsync(ANDROID_CHANNEL, { name: 'Edra', importance: module.AndroidImportance.DEFAULT }).catch(() => {})
    }
  },

  /** A notification tap's data payload, live or the one that launched the app (once). */
  onTap(listener: (data: unknown) => void): () => void {
    const module = notifications()
    if (!module) return () => {}
    let handled: string | null = null
    const deliver = (response: { notification: { request: { identifier: string; content: { data?: unknown } } } } | null) => {
      if (!response) return
      const id = response.notification.request.identifier
      if (id && id === handled) return
      handled = id
      listener(response.notification.request.content.data ?? null)
    }
    try {
      deliver(module.getLastNotificationResponse())
      module.clearLastNotificationResponse()
    } catch {}
    try {
      const subscription = module.addNotificationResponseReceivedListener(deliver)
      return () => subscription.remove()
    } catch {
      return () => {}
    }
  },
}

function tokenOf(raw: { data?: unknown } | null | undefined): NativeToken | null {
  const token = typeof raw?.data === 'string' ? raw.data.trim() : ''
  if (token.length < 16) return null
  return Platform.OS === 'ios' ? { platform: 'ios', provider: 'apns', token } : { platform: 'android', provider: 'fcm', token }
}

/** The device's APNs/FCM token; null on a simulator or a build without push credentials. */
export const nativeTokens: TokenSource = {
  async token() {
    const module = notifications()
    if (!module) return null
    try {
      return tokenOf(await module.getDevicePushTokenAsync())
    } catch {
      return null
    }
  },
  onRefresh(listener) {
    const module = notifications()
    if (!module) return () => {}
    try {
      const subscription = module.addPushTokenListener((raw) => {
        const token = tokenOf(raw)
        if (token) listener(token)
      })
      return () => subscription.remove()
    } catch {
      return () => {}
    }
  },
}

const DEVICE_KEY = 'edra.pushDevice'

export const deviceIdStore: DeviceIdStore = {
  read: () => getItem(DEVICE_KEY),
  save: (value) => setItem(DEVICE_KEY, value),
}
