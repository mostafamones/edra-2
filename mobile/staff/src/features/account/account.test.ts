// Run: node --test mobile/staff/src/features/account/*.test.ts (Node ≥ 22.18, no dependencies).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiClient } from '../../core/api.ts'
import { AccountScope } from '../../core/ownership.ts'
import { AccountApi, DELETE_CONFIRMATION, decodeAccount, decodeContacts, displayPhone, endsContactOperation, failureMessage, type Preferences, type Upload } from './api.ts'
import { clampOffset, cropRect, imageLayout, zoomOffset } from './crop.ts'
import { AccountModel, clockOptions } from './model.ts'
import { PushDevices, pushTarget, type NativeToken } from './push.ts'

const tick = async (n = 10) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r))
}

const PREFS = { time_format: '12h', push_messages: true, push_mentions: true, push_added: false }
const ACCOUNT = {
  user_id: 'u1', full_name: 'Mona Adel', display_name: null, name: 'Mona Adel', avatar_url: 'https://cdn.example/a.webp',
  avatar_expires_at: '2026-12-23T12:00:00Z', avatar_version: 'v1', login_phone: '+201001234567', preferences: PREFS,
}

type Route = (init: RequestInit, url: URL) => Response | Promise<Response>

function setup(routes: Record<string, Route>, upload?: Upload) {
  const requests: { method: string; path: string; body: unknown; headers: Record<string, string> }[] = []
  const fetch = async (url: string, init: RequestInit) => {
    const parsed = new URL(url)
    const path = parsed.pathname.replace(/^\//, '')
    const method = init.method ?? 'GET'
    requests.push({ method, path: `${path}${parsed.search}`, body: init.body ? JSON.parse(String(init.body)) : null, headers: init.headers as Record<string, string> })
    const route = routes[`${method} ${path}`]
    return route ? route(init, parsed) : new Response('{}', { status: 404 })
  }
  let id = 0
  const client = new ApiClient({ origin: 'https://api.example.test', auth: { accessToken: async () => 'token' }, fetch, newId: () => `id-${++id}` })
  const scope = new AccountScope()
  const api = new AccountApi({ api: client, signal: scope.signal, newId: () => `key-${++id}`, upload: upload ?? (async () => ({ status: 500, text: '' })) })
  return { api, scope, requests }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const error = (status: number, code: string, details: unknown = null, message = 'Refused') => json({ error: { code, message, details } }, status)

test('decodeAccount reads the account and refuses a malformed one', () => {
  const account = decodeAccount(ACCOUNT)
  assert.equal(account.fullName, 'Mona Adel')
  assert.equal(account.displayName, null)
  assert.equal(account.loginPhone, '+201001234567')
  assert.deepEqual(account.preferences, { timeFormat: '12h', pushMessages: true, pushMentions: true, pushAdded: false })
  assert.equal(decodeAccount({ ...ACCOUNT, avatar_url: 'http://insecure/a.png' }).avatarUrl, null)
  assert.throws(() => decodeAccount({ ...ACCOUNT, preferences: { ...PREFS, time_format: '36h' } }))
  assert.throws(() => decodeAccount({ ...ACCOUNT, preferences: { ...PREFS, push_added: 'yes' } }))
  assert.throws(() => decodeAccount({ ...ACCOUNT, user_id: 7 }))
})

test('decodeContacts keeps only login-phone operations', () => {
  const op = { id: 'op1', purpose: 'login_phone', stage: 'old', new_phone: '+201112223334', recipient_last4: '4567', code_sent: true, expires_at: null, retry_at: null }
  const snapshot = decodeContacts({ login_phone: '+201001234567', operations: [op, { ...op, id: 'op2', purpose: 'parent_phone' }] })
  assert.deepEqual(snapshot.operations.map((o) => o.id), ['op1'])
  assert.throws(() => decodeContacts({ login_phone: null, operations: [{ ...op, stage: 'later' }] }))
})

test('read maps an uncoded 404 to unsupported and a coded failure to its kind', async () => {
  const { api } = setup({})
  const missing = await api.read()
  assert.equal(missing.ok, false)
  assert.equal(!missing.ok && missing.error.kind, 'unsupported')

  const { api: api2 } = setup({ 'GET api/v1/account': () => error(503, 'SERVICE_UNAVAILABLE') })
  const down = await api2.read()
  assert.equal(!down.ok && down.error.kind, 'unavailable')
})

test('updateNames sends snake_case with an idempotency key and surfaces field errors', async () => {
  const { api, requests } = setup({
    'PATCH api/v1/account': (init) => {
      const body = JSON.parse(String(init.body))
      if (!body.full_name.trim()) return error(400, 'INVALID_REQUEST', { field_errors: { full_name: 'Required' } })
      return json({ full_name: body.full_name, display_name: body.display_name, name: body.display_name ?? body.full_name })
    },
  })
  const ok = await api.updateNames({ fullName: 'Mona Adel', displayName: 'Mona' })
  assert.deepEqual(ok, { ok: true, value: { fullName: 'Mona Adel', displayName: 'Mona', name: 'Mona' } })
  assert.deepEqual(requests[0]!.body, { full_name: 'Mona Adel', display_name: 'Mona' })
  assert.ok(requests[0]!.headers['Idempotency-Key'])

  const bad = await api.updateNames({ fullName: ' ', displayName: null })
  assert.equal(!bad.ok && bad.error.kind, 'invalid')
  assert.equal(!bad.ok && bad.error.fieldErrors?.fullName, 'Required')
})

test('uploadAvatar posts multipart through the upload port and reads a version conflict', async () => {
  let sent: { url: string; headers: Record<string, string>; form: FormData } | null = null
  let status = 200
  const upload: Upload = async (url, headers, form) => {
    sent = { url, headers, form }
    return status === 200
      ? { status, text: JSON.stringify({ avatar_url: 'https://cdn.example/b.webp', avatar_expires_at: 'x', avatar_version: 'v2' }) }
      : { status, text: JSON.stringify({ error: { code: 'ACCOUNT_CONFLICT', message: 'Changed', details: { reason: 'avatar_conflict', current: { avatar_url: null, avatar_expires_at: null, avatar_version: 'v3' } } } }) }
  }
  const { api } = setup({}, upload)
  const ok = await api.uploadAvatar({ uri: 'file:///crop.jpg', mime: 'image/jpeg' }, 'v1')
  assert.deepEqual(ok, { ok: true, value: { avatarUrl: 'https://cdn.example/b.webp', avatarExpiresAt: 'x', avatarVersion: 'v2' } })
  const request = sent as unknown as { url: string; headers: Record<string, string>; form: FormData }
  assert.equal(request.url, 'https://api.example.test/api/v1/account/avatar')
  assert.equal(request.headers.Authorization, 'Bearer token')
  assert.equal(request.form.get('expected'), 'v1')

  status = 409
  const conflict = await api.uploadAvatar({ uri: 'file:///crop.jpg', mime: 'image/jpeg' }, 'v1')
  assert.equal(!conflict.ok && conflict.error.kind, 'conflict')
  assert.equal(!conflict.ok && conflict.error.reason, 'avatar_conflict')
  assert.equal(!conflict.ok && conflict.error.currentAvatar?.avatarVersion, 'v3')
  assert.equal(!conflict.ok && failureMessage(conflict.error), 'Your picture changed elsewhere. Try again.')
})

test('removeAvatar sends the expected version as a query', async () => {
  const { api, requests } = setup({ 'DELETE api/v1/account/avatar': () => json({ avatar_url: null, avatar_expires_at: null, avatar_version: null }) })
  const result = await api.removeAvatar('v1')
  assert.equal(result.ok, true)
  assert.equal(requests[0]!.path, 'api/v1/account/avatar?expected=v1')
})

test('contact actions post the login-phone flow and map reasons', async () => {
  const op = { id: 'op1', purpose: 'login_phone', stage: 'new', new_phone: '+201112223334', recipient_last4: '3334', code_sent: true, expires_at: null, retry_at: null }
  const { api, requests } = setup({
    'POST api/v1/account/contacts': (init) => {
      const body = JSON.parse(String(init.body))
      if (body.action === 'start') return json({ operation: op, send_error: null })
      if (body.action === 'verify' && body.code === '000000') return error(400, 'ACCOUNT_CONTACT_INVALID', { reason: 'invalid_code' })
      if (body.action === 'verify') return json({ completed: true })
      return json({ canceled: true })
    },
  })
  const started = await api.contactAction({ action: 'start', phone: '+201112223334' })
  assert.deepEqual(requests[0]!.body, { action: 'start', purpose: 'login_phone', phone: '+201112223334' })
  assert.equal(started.ok && started.value.kind === 'operation' && started.value.operation.stage, 'new')
  const wrong = await api.contactAction({ action: 'verify', operationId: 'op1', code: '000000' })
  assert.deepEqual(requests[1]!.body, { action: 'verify', operation_id: 'op1', code: '000000' })
  assert.equal(!wrong.ok && failureMessage(wrong.error), 'That code is incorrect.')
  assert.equal(!wrong.ok && endsContactOperation(wrong.error.reason), false)
  assert.equal(endsContactOperation('locked'), true)
  const done = await api.contactAction({ action: 'verify', operationId: 'op1', code: '123456' })
  assert.deepEqual(done, { ok: true, value: { kind: 'completed' } })
  assert.equal(displayPhone('+201001234567'), '01001234567')
})

test('deleteAccount posts the exact phrase with a key and surfaces the owner refusal', async () => {
  let owner = true
  const { api, requests } = setup({
    'POST api/v1/account/deletion': () => owner
      ? error(409, 'ACCOUNT_CONFLICT', { reason: 'owner_must_transfer' }, 'Transfer or delete the academies you own first.')
      : json({ deleted: true }),
  })
  const refused = await api.deleteAccount(DELETE_CONFIRMATION)
  assert.equal(!refused.ok && refused.error.kind, 'conflict')
  assert.equal(!refused.ok && failureMessage(refused.error), 'Transfer or delete the academies you own first.')
  assert.deepEqual(requests[0]!.body, { confirmation: 'delete my account' })
  assert.ok(requests[0]!.headers['Idempotency-Key'])
  owner = false
  assert.deepEqual(await api.deleteAccount(DELETE_CONFIRMATION), { ok: true, value: true })
})

test('AccountModel applies a preference change at once and rolls back only its own fields on refusal', async () => {
  let refuse = false
  const { api, scope, requests } = setup({
    'GET api/v1/account': () => json(ACCOUNT),
    'PATCH api/v1/account/preferences': (init) => {
      if (refuse) return error(503, 'SERVICE_UNAVAILABLE', null, 'Try later')
      return json({ preferences: { ...PREFS, ...JSON.parse(String(init.body)) } })
    },
  })
  const seen: Preferences[] = []
  const model = new AccountModel({ api, scope, onUnauthenticated: () => {}, onPreferences: (p) => void seen.push(p) })
  await model.load()
  assert.equal(model.status, 'ready')

  const saved = model.updatePreferences({ pushAdded: true })
  assert.equal(model.preferences?.pushAdded, true, 'optimistic')
  assert.equal(await saved, true)
  assert.deepEqual(requests.at(-1)!.body, { push_added: true })
  assert.equal(model.preferences?.pushAdded, true)

  refuse = true
  const refused = model.updatePreferences({ timeFormat: '24h' })
  assert.equal(model.preferences?.timeFormat, '24h')
  assert.equal(await refused, false)
  assert.equal(model.preferences?.timeFormat, '12h')
  assert.equal(model.preferences?.pushAdded, true, 'an earlier acknowledged change stays')
  assert.equal(model.preferencesError, 'Try later')
  assert.ok(seen.length >= 4)
})

test('AccountModel: a 401 signs the scope out, an unsupported server hides the account, ended scopes commit nothing', async () => {
  let status = 401
  const { api, scope } = setup({ 'GET api/v1/account': () => (status === 200 ? json(ACCOUNT) : error(status, 'UNAUTHENTICATED')) })
  let signedOut = 0
  const model = new AccountModel({ api, scope, onUnauthenticated: () => void signedOut++ })
  await model.load()
  assert.equal(signedOut, 1)

  const unsupported = new AccountModel({ api: setup({}).api, scope: new AccountScope(), onUnauthenticated: () => {} })
  await unsupported.load()
  assert.equal(unsupported.status, 'unsupported')

  status = 200
  const load = model.load()
  scope.end()
  await load
  assert.equal(model.account, null)
})

test('clockOptions follows the time format', () => {
  const at = new Date('2026-12-23T16:30:00Z')
  assert.equal(at.toLocaleTimeString('en-US', { ...clockOptions('24h'), timeZone: 'UTC' }), '16:30')
  assert.match(at.toLocaleTimeString('en-US', { ...clockOptions('12h'), timeZone: 'UTC' }), /^4:30\sPM$/)
})

function pushSetup(token: NativeToken | null = { platform: 'ios', provider: 'apns', token: 'a'.repeat(64) }) {
  const calls: string[] = []
  let stored: string | null = null
  let active = true
  let refresh: ((token: NativeToken) => void) | null = null
  const devices = new PushDevices({
    api: {
      registerPushDevice: async (device) => (calls.push(`register ${device.token.slice(0, 3)} ${device.deviceId}`), { ok: true, value: true }),
      unregisterPushDevice: async (deviceId) => (calls.push(`unregister ${deviceId}`), { ok: true, value: true }),
    },
    tokens: { token: async () => token, onRefresh: (listener) => ((refresh = listener), () => { refresh = null }) },
    store: { read: () => stored, save: (value) => void (stored = value) },
    newId: () => 'device-0001',
    isActive: () => active,
  })
  return { devices, calls, end: () => void (active = false), rotate: (t: NativeToken) => refresh?.(t) }
}

const ON: Preferences = { timeFormat: '12h', pushMessages: true, pushMentions: false, pushAdded: false }
const OFF: Preferences = { ...ON, pushMessages: false }

test('PushDevices registers once while allowed and a category is on, and removes the device when either stops', async () => {
  const { devices, calls, rotate } = pushSetup()
  await devices.sync('granted', ON)
  await devices.sync('granted', ON)
  assert.deepEqual(calls, ['register aaa device-0001'])
  rotate({ platform: 'ios', provider: 'apns', token: 'b'.repeat(64) })
  await tick()
  assert.deepEqual(calls.at(-1), 'register bbb device-0001')
  await devices.sync('granted', OFF)
  assert.deepEqual(calls.at(-1), 'unregister device-0001')
  await devices.sync('denied', OFF)
  assert.equal(calls.length, 3, 'one removal is enough')
  await devices.sync('unavailable', ON)
  assert.equal(calls.length, 3, 'an unavailable check changes nothing')
})

test('PushDevices unregisters before sign-out only when this install registered, and never after the scope ends', async () => {
  const fresh = pushSetup()
  await fresh.devices.unregister()
  assert.deepEqual(fresh.calls, [])

  const { devices, calls, end } = pushSetup()
  await devices.sync('granted', ON)
  await devices.unregister()
  assert.deepEqual(calls, ['register aaa device-0001', 'unregister device-0001'])

  const late = pushSetup()
  const sync = late.devices.sync('granted', ON)
  late.end()
  await sync
  assert.deepEqual(late.calls, [])

  const none = pushSetup(null)
  await none.devices.sync('granted', ON)
  assert.deepEqual(none.calls, [])
})

test('pushTarget reads the concern and academy from a payload', () => {
  assert.deepEqual(pushTarget({ concern_id: 'c1', academy_id: 'a1', title: 'Exam week' }), { concernId: 'c1', academyId: 'a1', title: 'Exam week' })
  assert.deepEqual(pushTarget({ concernId: 'c1', academyId: 'a1' }), { concernId: 'c1', academyId: 'a1', title: null })
  assert.equal(pushTarget({ concern_id: 'c1' }), null)
  assert.equal(pushTarget('nope'), null)
})

test('crop geometry matches the student app', () => {
  assert.deepEqual(clampOffset({ x: 500, y: 500 }, { width: 1000, height: 500 }, 200, 1), { x: 100, y: 0 })
  assert.deepEqual(zoomOffset({ x: 50, y: 0 }, { width: 1000, height: 1000 }, 200, 2, 1), { x: 0, y: 0 })
  assert.deepEqual(cropRect({ width: 1000, height: 1000 }, 200, 2, { x: 0, y: 0 }), { originX: 250, originY: 250, width: 500, height: 500 })
  assert.deepEqual(imageLayout({ width: 1000, height: 500 }, 200, 1, { x: 0, y: 0 }), { width: 400, height: 200, left: -100, top: 0 })
})
