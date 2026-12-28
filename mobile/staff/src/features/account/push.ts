import type { AccountApi, Preferences, PushPlatform, PushProvider } from './api.ts'

// Push device registration for the signed-in staff member, free of native imports so it runs under `node --test`.
// The native adapter (`pushNative.ts`) supplies the token and permission when `expo-notifications` is in the build.

export type PushPermission = 'granted' | 'denied' | 'undetermined' | 'unavailable'
export type NativeToken = Readonly<{ platform: PushPlatform; provider: PushProvider; token: string }>

export type TokenSource = Readonly<{
  token: () => Promise<NativeToken | null>
  onRefresh?: (listener: (token: NativeToken) => void) => () => void
}>

/** A small device value (not a credential), e.g. SecureStore's synchronous get/set. */
export type DeviceIdStore = Readonly<{ read: () => string | null; save: (value: string) => void }>

export type PushDevicesDeps = Readonly<{
  api: Pick<AccountApi, 'registerPushDevice' | 'unregisterPushDevice'>
  tokens: TokenSource
  store: DeviceIdStore
  newId: () => string
  isActive: () => boolean
}>

/** At least one push category is on. */
export const anyPush = (preferences: Pick<Preferences, 'pushMessages' | 'pushMentions' | 'pushAdded'>) =>
  preferences.pushMessages || preferences.pushMentions || preferences.pushAdded

/**
 * Registers this device's token while the system allows notifications and a category is on, and removes it when
 * either stops, or before sign-out. Only the newest sync commits; nothing registers after the account scope ends.
 */
export class PushDevices {
  private readonly deps: PushDevicesDeps
  private registered: string | null = null
  /** Whether this launch already told the server this device has no token (one removal per launch is enough). */
  private cleared = false
  private runs = 0
  private stopRefresh: (() => void) | null = null
  private deviceId: string | null = null

  constructor(deps: PushDevicesDeps) {
    this.deps = deps
  }

  async sync(permission: PushPermission, preferences: Preferences | null): Promise<void> {
    if (!this.deps.isActive() || !preferences) return
    const run = ++this.runs
    if (permission !== 'granted' || !anyPush(preferences)) {
      this.stopListening()
      // An unavailable check (an older build) says nothing about the device; leave any registration alone.
      if (permission === 'unavailable' || (!this.registered && this.cleared)) return
      this.registered = null
      this.cleared = true
      await this.deps.api.unregisterPushDevice(this.id())
      return
    }
    const token = await this.deps.tokens.token().catch(() => null)
    if (!token || !this.deps.isActive() || run !== this.runs) return
    await this.register(token, run)
    if (!this.stopRefresh && this.deps.tokens.onRefresh && run === this.runs) {
      this.stopRefresh = this.deps.tokens.onRefresh((next) => void this.register(next, this.runs))
    }
  }

  /** Before sign-out, while the session still works; bounded so signing out never waits long offline. */
  async unregister(timeoutMs = 2500): Promise<void> {
    this.runs += 1
    this.stopListening()
    // Without a stored device id this installation never registered.
    const had = this.registered !== null || (!this.cleared && this.storedId() !== null)
    this.registered = null
    if (!had) return
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      await this.deps.api.unregisterPushDevice(this.id(), controller.signal)
    } finally {
      clearTimeout(timer)
    }
  }

  dispose() {
    this.runs += 1
    this.stopListening()
  }

  private async register(token: NativeToken, run: number) {
    if (this.registered === token.token || !this.deps.isActive() || run !== this.runs) return
    const result = await this.deps.api.registerPushDevice({ ...token, deviceId: this.id() })
    if (result.ok && this.deps.isActive() && run === this.runs) {
      this.registered = token.token
      this.cleared = false
    }
  }

  private stopListening() {
    this.stopRefresh?.()
    this.stopRefresh = null
  }

  private storedId(): string | null {
    if (this.deviceId) return this.deviceId
    try {
      const id = this.deps.store.read()
      return id && id.length >= 8 && id.length <= 128 ? id : null
    } catch {
      return null
    }
  }

  /** A stable id for this installation, kept on the device. */
  private id(): string {
    let id = this.storedId()
    if (!id) {
      id = this.deps.newId()
      try {
        this.deps.store.save(id)
      } catch {}
    }
    this.deviceId = id
    return id
  }
}

/** A tapped push's concern: its id and academy, or null for anything else. */
export type PushTarget = Readonly<{ concernId: string; academyId: string; title: string | null }>

/** Reads `concern_id`/`academy_id` (or camelCase) from a notification's data payload. */
export function pushTarget(data: unknown): PushTarget | null {
  if (!data || typeof data !== 'object') return null
  const json = data as Record<string, unknown>
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = json[key]
      if (typeof value === 'string' && value.trim()) return value.trim()
    }
    return null
  }
  const concernId = pick('concern_id', 'concernId')
  const academyId = pick('academy_id', 'academyId')
  if (!concernId || !academyId) return null
  return { concernId, academyId, title: pick('concern_title', 'title') }
}
