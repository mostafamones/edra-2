import { ApiError, UNCODED_ERROR, type ApiClient, type ApiFailure } from '../../core/api.ts'

// The staff account contract (`/api/v1/account*`, bearer, snake_case): names, picture with opaque version checks,
// the login phone changed through verified codes, preferences and push devices. Decoders check the fields the
// screens rely on; anything else is an unreadable response.

export const TIME_FORMATS = ['12h', '24h'] as const
export type TimeFormat = (typeof TIME_FORMATS)[number]

export type Preferences = Readonly<{ timeFormat: TimeFormat; pushMessages: boolean; pushMentions: boolean; pushAdded: boolean }>
export type PreferencesPatch = Partial<Preferences>

export type AvatarInfo = Readonly<{ avatarUrl: string | null; avatarExpiresAt: string | null; avatarVersion: string | null }>

export type Account = Readonly<{
  userId: string
  fullName: string | null
  displayName: string | null
  name: string | null
  loginPhone: string | null
  preferences: Preferences
}> & AvatarInfo

export type UpdatedNames = Readonly<{ fullName: string; displayName: string | null; name: string | null }>

export type ContactStage = 'old' | 'new' | 'verified'
export type ContactOperation = Readonly<{
  id: string
  stage: ContactStage
  newPhone: string
  recipientLast4: string
  codeSent: boolean
  expiresAt: string | null
  retryAt: string | null
}>
export type ContactsSnapshot = Readonly<{ loginPhone: string | null; operations: readonly ContactOperation[] }>

export type ContactAction =
  | Readonly<{ action: 'start'; phone: string }>
  | Readonly<{ action: 'resend'; operationId: string }>
  | Readonly<{ action: 'verify'; operationId: string; code: string }>
  | Readonly<{ action: 'complete'; operationId: string }>
  | Readonly<{ action: 'cancel'; operationId: string }>

export type ContactActionValue =
  | Readonly<{ kind: 'operation'; operation: ContactOperation; sendError: string | null }>
  | Readonly<{ kind: 'completed' }>
  | Readonly<{ kind: 'canceled' }>

/** The exact phrase the server checks before deleting an account. */
export const DELETE_CONFIRMATION = 'delete my account'

export type PushPlatform = 'ios' | 'android'
export type PushProvider = 'apns' | 'fcm' | 'expo'
export type PushDevice = Readonly<{ platform: PushPlatform; provider: PushProvider; token: string; deviceId: string }>

/**
 * `unsupported`: the server has no account endpoint yet (an uncoded 404). `cancelled` is never shown;
 * `unauthenticated` has already signed the scope out.
 */
export type AccountFailureKind = 'unauthenticated' | 'forbidden' | 'invalid' | 'conflict' | 'rate_limited' | 'network' | 'unavailable' | 'unsupported' | 'cancelled'

export type AccountFailure = Readonly<{
  kind: AccountFailureKind
  code: string | null
  reason: string | null
  message: string
  retryAt: string | null
  fieldErrors: Readonly<{ fullName?: string; displayName?: string }> | null
  /** The server's current picture after a version conflict. */
  currentAvatar: AvatarInfo | null
}>

export type AccountResult<T> = Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: AccountFailure }>

type Json = Record<string, unknown>

const object = (value: unknown, key: string): Json => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(key)
  return value as Json
}
const string = (json: Json, key: string): string => {
  const value = json[key]
  if (typeof value !== 'string') throw new TypeError(key)
  return value
}
const nullableString = (json: Json, key: string): string | null => {
  const value = json[key]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new TypeError(key)
  return value
}
const bool = (json: Json, key: string): boolean => {
  const value = json[key]
  if (typeof value !== 'boolean') throw new TypeError(key)
  return value
}
const oneOf = <T extends string>(json: Json, key: string, values: readonly T[]): T => {
  const value = json[key]
  if (typeof value !== 'string' || !(values as readonly string[]).includes(value)) throw new TypeError(key)
  return value as T
}

export function decodePreferences(value: unknown): Preferences {
  const json = object(value, 'preferences')
  return Object.freeze({
    timeFormat: oneOf(json, 'time_format', TIME_FORMATS),
    pushMessages: bool(json, 'push_messages'),
    pushMentions: bool(json, 'push_mentions'),
    pushAdded: bool(json, 'push_added'),
  })
}

/** Only an https (or inline image) picture is shown; anything else is treated as no picture. */
export function decodeAvatarInfo(value: unknown): AvatarInfo {
  const json = object(value, 'avatar')
  const url = nullableString(json, 'avatar_url')
  return Object.freeze({
    avatarUrl: url && /^(https:\/\/|data:image\/)/.test(url) ? url : null,
    avatarExpiresAt: nullableString(json, 'avatar_expires_at'),
    avatarVersion: nullableString(json, 'avatar_version'),
  })
}

export function decodeAccount(value: unknown): Account {
  const json = object(value, 'account')
  return Object.freeze({
    userId: string(json, 'user_id'),
    fullName: nullableString(json, 'full_name'),
    displayName: nullableString(json, 'display_name'),
    name: nullableString(json, 'name'),
    ...decodeAvatarInfo(json),
    loginPhone: nullableString(json, 'login_phone'),
    preferences: decodePreferences(json.preferences),
  })
}

export function decodeNames(value: unknown): UpdatedNames {
  const json = object(value, 'names')
  return Object.freeze({ fullName: string(json, 'full_name'), displayName: nullableString(json, 'display_name'), name: nullableString(json, 'name') })
}

function decodeOperation(value: unknown): ContactOperation {
  const json = object(value, 'operation')
  if (json.purpose !== undefined && json.purpose !== 'login_phone') throw new TypeError('purpose')
  return Object.freeze({
    id: string(json, 'id'),
    stage: oneOf(json, 'stage', ['old', 'new', 'verified'] as const),
    newPhone: string(json, 'new_phone'),
    recipientLast4: string(json, 'recipient_last4'),
    codeSent: bool(json, 'code_sent'),
    expiresAt: nullableString(json, 'expires_at'),
    retryAt: nullableString(json, 'retry_at'),
  })
}

export function decodeContacts(value: unknown): ContactsSnapshot {
  const json = object(value, 'contacts')
  if (!Array.isArray(json.operations)) throw new TypeError('operations')
  // Only the login phone can change here; an operation for anything else is ignored rather than offered.
  const operations = json.operations.filter((row) => object(row, 'operation').purpose === undefined || (row as Json).purpose === 'login_phone')
  return Object.freeze({ loginPhone: nullableString(json, 'login_phone'), operations: Object.freeze(operations.map(decodeOperation)) })
}

export function decodeContactAction(value: unknown): ContactActionValue {
  const json = object(value, 'contact')
  if (json.completed === true) return { kind: 'completed' }
  if (json.canceled === true) return { kind: 'canceled' }
  return { kind: 'operation', operation: decodeOperation(json.operation), sendError: nullableString(json, 'send_error') }
}

const NETWORK = "Couldn't reach Edra. Check your connection and try again."

/** Maps a client error (structured callers) to a screen-ready failure. */
export function accountFailure(error: unknown): AccountFailure {
  const base: AccountFailure = { kind: 'network', code: null, reason: null, message: NETWORK, retryAt: null, fieldErrors: null, currentAvatar: null }
  if (!(error instanceof ApiError)) return base
  const failure: ApiFailure | null = error.failure
  const details = isRecord(failure?.details) ? failure.details : null
  const fields = isRecord(details?.field_errors) ? details.field_errors : null
  let currentAvatar: AvatarInfo | null = null
  if (details?.current) {
    try {
      currentAvatar = decodeAvatarInfo(details.current)
    } catch {}
  }
  const common = {
    code: failure?.code ?? null,
    reason: typeof details?.reason === 'string' ? details.reason : null,
    message: failure?.message ?? 'Something went wrong. Try again.',
    retryAt: typeof details?.retry_at === 'string' ? details.retry_at : null,
    fieldErrors: fields ? {
      fullName: typeof fields.full_name === 'string' ? fields.full_name : undefined,
      displayName: typeof fields.display_name === 'string' ? fields.display_name : undefined,
    } : null,
    currentAvatar,
  }
  switch (error.kind) {
    case 'cancelled': return { ...common, kind: 'cancelled', message: '' }
    case 'network': return base
    case 'unauthenticated': return { ...common, kind: 'unauthenticated', message: 'Your session has ended. Sign in again.' }
    case 'forbidden': return { ...common, kind: 'forbidden', message: failure?.message ?? "You can't change this." }
    case 'server': return { ...common, kind: 'unavailable', message: error.message || 'Something went wrong. Try again.' }
    case 'rejected': {
      const status = failure?.status ?? 0
      if (status === 404 && failure?.code === UNCODED_ERROR) return { ...common, kind: 'unsupported', message: 'Account settings need a newer server.' }
      if (status === 429 || failure?.code === 'THROTTLED') return { ...common, kind: 'rate_limited' }
      if (status === 409) return { ...common, kind: 'conflict' }
      if (status === 400 || status === 413 || status === 415 || status === 422) return { ...common, kind: 'invalid' }
      return { ...common, kind: 'unavailable' }
    }
  }
}

const REASONS: Record<string, string> = {
  invalid_phone: 'Enter a valid Egyptian mobile number.',
  same_phone: 'This is already your number.',
  phone_taken: 'This number is already used by another account.',
  phone_unverified: "Your account phone isn't verified.",
  cooldown: 'Wait a moment before requesting another code.',
  rate_limited: 'Too many codes were requested. Try again later.',
  delivery_failed: "Couldn't send the code. Try again.",
  delivery_unavailable: "Couldn't send the code. Try again later.",
  invalid_code: 'That code is incorrect.',
  expired: 'This code has expired. Request a new one.',
  unsent: 'Request a code first.',
  locked: 'Too many attempts. Start again.',
  used: 'This verification has ended. Start again.',
  invalid: 'This verification has ended. Start again.',
  ended: 'This change has ended. Start again.',
  stale: 'Your number changed elsewhere. Start again.',
  busy: 'This change is already in progress. Try again in a moment.',
  unverified: 'Verify the code first.',
  commit_failed: "Couldn't save your new number. Try again.",
  uncertain: "Couldn't confirm whether this changed. Reload to check.",
  avatar_conflict: 'Your picture changed elsewhere. Try again.',
}

export function failureMessage(failure: AccountFailure): string {
  return (failure.reason && REASONS[failure.reason]) || failure.message || 'Something went wrong. Try again.'
}

/** Reasons after which the pending phone change is gone and the flow starts over. */
export function endsContactOperation(reason: string | null): boolean {
  return !!reason && ['locked', 'stale', 'used', 'invalid', 'ended', 'phone_taken', 'same_phone', 'session_inactive', 'not_authenticated'].includes(reason)
}

/** `+201001234567` as `01001234567`, as people type it. */
export function displayPhone(phone: string | null): string | null {
  return phone ? phone.replace(/^\+20/, '0') : null
}

/** A multipart upload: posts `form` to the absolute URL with the bearer headers and returns the status and body. */
export type Upload = (url: string, headers: Record<string, string>, form: FormData, signal: AbortSignal) => Promise<Readonly<{ status: number; text: string }>>

export type AccountDeps = Readonly<{
  api: Pick<ApiClient, 'get' | 'post' | 'patch' | 'delete' | 'transfer'>
  signal: AbortSignal
  newId: () => string
  /** React Native's own `fetch` serializes `{ uri, type, name }` form files (expo/fetch does not). */
  upload: Upload
}>

/** The account calls; every result is a value, never a throw. */
export class AccountApi {
  private readonly deps: AccountDeps

  constructor(deps: AccountDeps) {
    this.deps = deps
  }

  read(): Promise<AccountResult<Account>> {
    return this.run(() => this.deps.api.get('api/v1/account', { signal: this.deps.signal, structuredErrors: true, decode: decodeAccount }))
  }

  updateNames(input: Readonly<{ fullName: string; displayName: string | null }>): Promise<AccountResult<UpdatedNames>> {
    return this.run(() => this.deps.api.patch('api/v1/account', { full_name: input.fullName, display_name: input.displayName }, this.deps.newId(),
      { signal: this.deps.signal, structuredErrors: true, decode: decodeNames }))
  }

  updatePreferences(patch: PreferencesPatch): Promise<AccountResult<Preferences>> {
    const body: Json = {}
    if (patch.timeFormat !== undefined) body.time_format = patch.timeFormat
    if (patch.pushMessages !== undefined) body.push_messages = patch.pushMessages
    if (patch.pushMentions !== undefined) body.push_mentions = patch.pushMentions
    if (patch.pushAdded !== undefined) body.push_added = patch.pushAdded
    return this.run(() => this.deps.api.patch('api/v1/account/preferences', body, this.deps.newId(),
      { signal: this.deps.signal, structuredErrors: true, decode: (json) => decodePreferences(object(json, 'body').preferences) }))
  }

  removeAvatar(expected: string | null): Promise<AccountResult<AvatarInfo>> {
    const query = expected ? `?expected=${encodeURIComponent(expected)}` : ''
    return this.run(() => this.deps.api.delete(`api/v1/account/avatar${query}`, this.deps.newId(), { signal: this.deps.signal, structuredErrors: true, decode: decodeAvatarInfo }))
  }

  /** Posts the cropped square picture; `expected` is the picture version it replaces. */
  async uploadAvatar(file: Readonly<{ uri: string; mime: string }>, expected: string | null): Promise<AccountResult<AvatarInfo>> {
    const ext = file.mime === 'image/png' ? 'png' : file.mime === 'image/webp' ? 'webp' : 'jpg'
    let response: Readonly<{ status: number; text: string }> | null = null
    // One key for the logical upload, reused by the retry after a refreshed token.
    const key = this.deps.newId()
    try {
      await this.deps.api.transfer('api/v1/account/avatar', async (url, headers) => {
        const form = new FormData()
        form.append('file', { uri: file.uri, type: file.mime, name: `avatar.${ext}` } as unknown as Blob)
        if (expected !== null) form.append('expected', expected)
        response = await this.deps.upload(url, { ...headers, Accept: 'application/json', 'Idempotency-Key': key }, form, this.deps.signal)
        return response.status
      }, this.deps.signal)
      return { ok: true, value: decodeAvatarInfo(JSON.parse((response as { text: string } | null)?.text ?? '')) }
    } catch (error) {
      const done = response as Readonly<{ status: number; text: string }> | null
      // `transfer` drops the error body; read the stable code and details from the response itself.
      if (error instanceof ApiError && error.kind === 'rejected' && done) {
        return { ok: false, error: accountFailure(new ApiError('rejected', 'rejected', envelope(done.status, done.text))) }
      }
      if (error instanceof ApiError) return { ok: false, error: accountFailure(error) }
      // An unreadable 2xx: the picture may have changed.
      return { ok: false, error: { kind: 'unavailable', code: null, reason: 'uncertain', message: "Couldn't confirm the new picture. Reload to check.", retryAt: null, fieldErrors: null, currentAvatar: null } }
    }
  }

  contacts(): Promise<AccountResult<ContactsSnapshot>> {
    return this.run(() => this.deps.api.get('api/v1/account/contacts', { signal: this.deps.signal, structuredErrors: true, decode: decodeContacts }))
  }

  contactAction(action: ContactAction): Promise<AccountResult<ContactActionValue>> {
    const body = action.action === 'start' ? { action: 'start', purpose: 'login_phone', phone: action.phone }
      : action.action === 'verify' ? { action: 'verify', operation_id: action.operationId, code: action.code }
        : { action: action.action, operation_id: action.operationId }
    return this.run(() => this.deps.api.post('api/v1/account/contacts', body, this.deps.newId(), { signal: this.deps.signal, structuredErrors: true, decode: decodeContactAction }))
  }

  /**
   * Erases this account (`POST /api/v1/account/deletion`): the server anonymizes it, removes its push devices and
   * ends every session, so the caller signs out locally afterwards. Owners are refused (`owner_must_transfer`).
   */
  deleteAccount(confirmation: string): Promise<AccountResult<true>> {
    return this.run(() => this.deps.api.post('api/v1/account/deletion', { confirmation }, this.deps.newId(), {
      signal: this.deps.signal, structuredErrors: true,
      decode: (json) => {
        if (object(json, 'deletion').deleted !== true) throw new TypeError('deleted')
        return true as const
      },
    }))
  }

  registerPushDevice(device: PushDevice): Promise<AccountResult<true>> {
    return this.run(() => this.deps.api.post('api/v1/account/push-devices', { platform: device.platform, provider: device.provider, token: device.token, device_id: device.deviceId },
      this.deps.newId(), { signal: this.deps.signal, structuredErrors: true, decode: () => true as const }))
  }

  /** `signal`: a short-lived one, so sign-out can bound the request after the account scope ends. */
  unregisterPushDevice(deviceId: string, signal?: AbortSignal): Promise<AccountResult<true>> {
    return this.run(() => this.deps.api.delete(`api/v1/account/push-devices?device_id=${encodeURIComponent(deviceId)}`, this.deps.newId(),
      { signal: signal ?? this.deps.signal, structuredErrors: true, decode: () => true as const }))
  }

  private async run<T>(call: () => Promise<T>): Promise<AccountResult<T>> {
    try {
      return { ok: true, value: await call() }
    } catch (error) {
      return { ok: false, error: accountFailure(error) }
    }
  }
}

function envelope(status: number, text: string): ApiFailure {
  let error: Json | null = null
  try {
    const json: unknown = JSON.parse(text)
    error = isRecord(json) && isRecord(json.error) ? json.error : null
  } catch {}
  const code = typeof error?.code === 'string' ? error.code : null
  return Object.freeze({
    status,
    code: code ?? UNCODED_ERROR,
    message: typeof error?.message === 'string' ? error.message : "Couldn't upload your picture. Try again.",
    requestId: typeof error?.request_id === 'string' ? error.request_id : null,
    retryAfter: null,
    details: code ? error?.details ?? null : null,
  })
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
