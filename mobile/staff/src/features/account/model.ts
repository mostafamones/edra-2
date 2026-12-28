import { Model } from '../../core/model.ts'
import type { AccountScope } from '../../core/ownership.ts'
import { failureMessage, type Account, type AccountApi, type AccountFailure, type AvatarInfo, type Preferences, type PreferencesPatch, type UpdatedNames } from './api.ts'

/** `unsupported`: a server without the account endpoints; Settings leaves the Account rows out. */
export type AccountStatus = 'idle' | 'loading' | 'ready' | 'failed' | 'unsupported'

export type AccountModelDeps = Readonly<{
  api: Pick<AccountApi, 'read' | 'updatePreferences'>
  scope: AccountScope
  /** Scope-bound sign-out. */
  onUnauthenticated: () => void
  /** The name or picture changed: Settings and the top bars reload the profile. */
  onIdentityChanged?: () => void
  /** The preferences changed (loaded, saved or rolled back), for push registration. */
  onPreferences?: (preferences: Preferences) => void
}>

/**
 * The signed-in staff member's account (`GET /api/v1/account`), account-level like the profile: academy changes keep
 * it. Preference changes apply at once and roll back if the server refuses them; only the newest load commits and
 * nothing commits after the scope ends.
 */
export class AccountModel extends Model {
  status: AccountStatus = 'idle'
  account: Account | null = null
  error: string | null = null
  /** The last refused preference change; cleared by the next change. */
  preferencesError: string | null = null
  private readonly deps: AccountModelDeps
  private loads = 0
  private patches = 0

  constructor(deps: AccountModelDeps) {
    super()
    this.deps = deps
  }

  get preferences(): Preferences | null {
    return this.account?.preferences ?? null
  }

  async load(): Promise<void> {
    const { scope } = this.deps
    const owner = ++this.loads
    if (!this.account) {
      this.status = 'loading'
      this.changed()
    }
    const result = await this.deps.api.read()
    if (!scope.isActive || owner !== this.loads) return
    if (!result.ok) {
      if (!this.handled(result.error)) return
      if (result.error.kind === 'unsupported') {
        this.account = null
        this.status = 'unsupported'
      } else if (!this.account) {
        this.status = 'failed'
        this.error = failureMessage(result.error)
      }
      return this.changed()
    }
    this.account = result.value
    this.status = 'ready'
    this.error = null
    this.changed()
    this.deps.onPreferences?.(result.value.preferences)
  }

  applyNames(names: UpdatedNames) {
    this.update(names)
    this.deps.onIdentityChanged?.()
  }

  applyAvatar(avatar: AvatarInfo) {
    this.update(avatar)
    this.deps.onIdentityChanged?.()
  }

  applyLoginPhone(loginPhone: string | null) {
    this.update({ loginPhone })
  }

  /**
   * Shows `patch` at once and saves it. A refusal puts back only the fields it changed, and only where nothing newer
   * replaced them meanwhile; the newest acknowledged change adopts the server's full preferences.
   */
  async updatePreferences(patch: PreferencesPatch): Promise<boolean> {
    const current = this.account?.preferences
    if (!current) return false
    const { scope } = this.deps
    const owner = ++this.patches
    const previous: PreferencesPatch = Object.fromEntries(Object.keys(patch).map((key) => [key, current[key as keyof Preferences]]))
    this.preferencesError = null
    this.setPreferences({ ...current, ...patch })
    const result = await this.deps.api.updatePreferences(patch)
    if (!scope.isActive || !this.account) return false
    if (result.ok) {
      if (owner === this.patches) this.setPreferences(result.value)
      return true
    }
    const now = this.account.preferences
    const restore: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(patch)) {
      if (now[key as keyof Preferences] === value) restore[key] = previous[key as keyof Preferences]
    }
    this.setPreferences({ ...now, ...restore })
    if (this.handled(result.error)) {
      this.preferencesError = failureMessage(result.error)
      this.changed()
    }
    return false
  }

  /** False for a failure that shows nothing: cancelled, or a definitive 401 (the scope signs out). */
  handled(error: AccountFailure): boolean {
    if (error.kind === 'cancelled') return false
    if (error.kind === 'unauthenticated') {
      this.deps.onUnauthenticated()
      return false
    }
    return true
  }

  private setPreferences(preferences: Preferences) {
    if (!this.account) return
    this.account = Object.freeze({ ...this.account, preferences: Object.freeze({ ...preferences }) })
    this.changed()
    this.deps.onPreferences?.(this.account.preferences)
  }

  private update(fields: Partial<Account>) {
    if (!this.account) return
    this.account = Object.freeze({ ...this.account, ...fields })
    this.changed()
  }
}

export const TIME_FORMAT_TITLES = { '12h': '12-hour', '24h': '24-hour' } as const

/** Names as the server stores them: trimmed, inner whitespace collapsed. */
export const normalizeName = (value: string) => value.trim().replace(/\s+/gu, ' ')

/** Edit profile has unsaved name edits when the normalized fields differ from the saved account. */
export function profileNamesDirty(account: Pick<Account, 'fullName' | 'displayName'> | null, fullName: string, displayName: string): boolean {
  if (!account) return false
  return normalizeName(fullName) !== (account.fullName ?? '') || (normalizeName(displayName) || null) !== (account.displayName ?? null)
}

/** `Intl` clock options for the account's time format (`hourCycle` keeps 24-hour midnight as 00). */
export function clockOptions(format: Preferences['timeFormat'] | null | undefined): Intl.DateTimeFormatOptions {
  if (format === '24h') return { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
  if (format === '12h') return { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }
  return { hour: 'numeric', minute: '2-digit' }
}
