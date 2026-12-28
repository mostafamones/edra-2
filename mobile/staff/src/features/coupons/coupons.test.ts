// Run: node --test src/features/coupons/coupons.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AcademyContext, RequestPort, Result } from '../sessions/port.ts'
import { isCouponRoute, StudentsNavigator } from '../students/navigation.ts'
import type { Coupon, CouponTypes } from './contract.ts'
import { BUSY, CouponBatchModel, CouponsModel, DEFAULT_BATCH_FILTER, INTERRUPTED, shareCodes, UNCERTAIN } from './models.ts'
import {
  batchCounts, batchTitle, batchUnused, copiedCount, couponsCsv, csvName, filterCodes, searchCodes, ticketState, normalizeName, normalizePrefix, parseQuantity, prefixTabs, redemptionLine, shareHeading, spokenCode, statusCounts, typeKey, unusedIds,
} from './present.ts'

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const YEAR = '33333333-3333-4333-8333-333333333333'
const TYPE = '55555555-5555-4555-8555-555555555555'

type Call = { method: string; path: string; body?: unknown; key?: string }
type Answer = (call: Call) => Result<unknown> | Promise<Result<unknown>>

function harness(answer: Answer, current: (c: AcademyContext) => boolean = () => true) {
  const calls: Call[] = []
  const owner = { unauthenticated: 0, forbidden: 0, onUnauthenticated() { this.unauthenticated++ }, onForbidden() { this.forbidden++ } }
  const run = async <T,>(call: Call) => { calls.push(call); return (await answer(call)) as Result<T> }
  const api: RequestPort = {
    get: <T,>(path: string) => run<T>({ method: 'GET', path }),
    post: <T,>(path: string, body: unknown, options?: { idempotencyKey?: string }) => run<T>({ method: 'POST', path, body, key: options?.idempotencyKey }),
    patch: <T,>(path: string, body: unknown, options?: { idempotencyKey?: string }) => run<T>({ method: 'PATCH', path, body, key: options?.idempotencyKey }),
  }
  return { calls, owner, deps: { api, isCurrent: current, owner } }
}

const context = { academyId: A, epoch: 1 }
const ok = <T,>(value: T): Result<T> => ({ ok: true, value })
const rejected = (status: number, code: string, message = code): Result<never> => ({ ok: false, error: { kind: 'rejected', failure: { status, code, message } } })
const TYPES: CouponTypes = {
  manager: true,
  year: { id: YEAR, start_year: 2026 },
  types: [{ id: null, name: 'Regular', prefix: 'REG', is_default: true, color: null, unused: 0, available: 0 }, { id: TYPE, name: 'Revision', prefix: 'REVI', is_default: false, color: 'rose', unused: 3, available: 1 }],
}
const PAGE = (ids: string[], hasMore = false) => ({ manager: true, page: 0, page_size: 25, has_more: hasMore, batches: ids.map((id) => ({ id, created_at: '2026-12-01T10:00:00Z', prefix: 'REG', quantity: 10, type_name: 'Regular', created_by_name: 'Nour', closed: false, redeemed: 0, revoked: 0 })) })
const coupon = (id: string, status: Coupon['status'], extra: Partial<Coupon> = {}): Coupon => ({ id, code: 'AB7K9M3R', prefix: 'REG', display_code: `REG-${id}`, status, redeemed_at: null, student_name: null, lesson_title: null, copied_at: null, ...extra })

const reads = (call: Call): Result<unknown> => {
  if (call.path.endsWith('/coupons/types')) return ok(TYPES)
  if (call.path.includes('/coupons/batches?')) return ok(PAGE(['b1'], true))
  return ok({})
}

test('types and batches load for the open year with search, prefix and pages', async () => {
  const h = harness((call) => call.path.includes('page=1') ? ok(PAGE(['b1', 'b2'])) : reads(call))
  const model = new CouponsModel(context, h.deps)
  await model.load()
  assert.deepEqual(h.calls.map((c) => c.path), [`api/v1/academies/${A}/coupons/types`, `api/v1/academies/${A}/coupons/batches?year_id=${YEAR}&page=0`])
  assert.equal(model.manager, true)
  assert.deepEqual(model.batches.map((b) => b.id), ['b1'])
  await model.loadMore()
  assert.deepEqual(model.batches.map((b) => b.id), ['b1', 'b2'], 'pages append without duplicates')
  assert.equal(model.hasMore, false)
  await model.loadBatches({ search: ' ab7k 9m ', prefix: 'REV' })
  assert.equal(h.calls.at(-1)!.path, `api/v1/academies/${A}/coupons/batches?year_id=${YEAR}&q=ab7k%209m&prefix=REV&page=0`)
})

test('a stale academy selection never commits reads or commands', async () => {
  let current = true
  const h = harness(reads, () => current)
  const model = new CouponsModel(context, h.deps)
  const loading = model.load()
  current = false
  await loading
  assert.equal(model.types, null)
  assert.equal(model.batches.length, 0)
  const batch = new CouponBatchModel(context, 'b1', h.deps)
  await batch.load()
  assert.equal(batch.codes.length, 0)
  assert.equal(await batch.revoke(coupon('c1', 'unused')), null)
  assert.equal(h.calls.filter((c) => c.method === 'POST').length, 0)
})

test('a failed refresh keeps loaded rows; 403 revalidates academies and clears them; 401 signs out without an access message', async () => {
  let mode: 'ok' | 'down' | 'forbidden' | 'signedOut' = 'ok'
  const h = harness((call) => mode === 'ok' ? reads(call) : mode === 'down' ? { ok: false, error: { kind: 'network' } } : { ok: false, error: { kind: mode === 'forbidden' ? 'forbidden' : 'unauthenticated' } })
  const model = new CouponsModel(context, h.deps)
  await model.load()
  mode = 'down'
  await model.loadBatches()
  assert.equal(model.batchesState.kind, 'failed')
  assert.equal(model.batches.length, 1)
  mode = 'forbidden'
  await model.loadBatches()
  assert.equal(model.batches.length, 0)
  assert.equal(h.owner.forbidden, 1)
  mode = 'signedOut'
  await model.loadTypes()
  assert.equal(h.owner.unauthenticated, 1)
  assert.equal(model.types, null)
  assert.deepEqual(model.typesState, { kind: 'failed', message: INTERRUPTED }, 'no access message and no endless spinner')
})

test('generation keeps one key and body until answered, so Retry cannot generate twice', async () => {
  let answer: Result<unknown> = { ok: false, error: { kind: 'network' } }
  const h = harness((call) => call.method === 'POST' ? answer : reads(call))
  const model = new CouponsModel(context, h.deps)
  await model.load()
  const first = await model.generate(TYPES.types[0]!, 25)
  assert.deepEqual(first, { ok: false, message: UNCERTAIN, uncertain: true })
  const post = h.calls.find((c) => c.method === 'POST')!
  assert.equal(post.path, `api/v1/academies/${A}/coupons/batches`)
  assert.deepEqual(post.body, { year_id: YEAR, type_id: null, quantity: 25 })
  assert.equal(model.pending?.kind, 'generate')
  // A second Generate is refused while the first is unconfirmed; nothing is sent.
  assert.deepEqual(await model.generate(TYPES.types[1]!, 5), { ok: false, message: BUSY, uncertain: false })
  assert.equal(h.calls.filter((c) => c.method === 'POST').length, 1)
  answer = rejected(503, 'INTERNAL')
  assert.equal((await model.retry())?.ok, false)
  answer = ok({ batch_id: post.key, quantity: 25 })
  assert.deepEqual(await model.retry(), { ok: true, value: { batch_id: post.key, quantity: 25, type_name: 'Regular', prefix: 'REG' } })
  const posts = h.calls.filter((c) => c.method === 'POST')
  assert.equal(posts.length, 3)
  assert.ok(posts.every((c) => c.key === post.key && JSON.stringify(c.body) === JSON.stringify(post.body)), 'every retry replays the same key and body')
  assert.equal(model.pending, null)
  // A new action after acknowledgment has a new key.
  await model.generate(TYPES.types[1]!, 5)
  assert.notEqual(h.calls.filter((c) => c.method === 'POST').at(-1)!.key, post.key)
})

test('a definitive refusal ends the command; Discard forgets an unconfirmed one', async () => {
  let answer: Result<unknown> = rejected(409, 'YEAR_CLOSED', 'This academic year is closed.')
  const h = harness((call) => call.method === 'POST' || call.method === 'PATCH' ? answer : reads(call))
  const model = new CouponsModel(context, h.deps)
  await model.load()
  assert.deepEqual(await model.generate(TYPES.types[1]!, 5), { ok: false, message: 'This academic year is closed.', uncertain: false, code: 'YEAR_CLOSED' })
  assert.equal(model.pending as unknown, null)
  answer = rejected(429, 'THROTTLED')
  assert.equal((await model.createType('Summer', 'SUM', 'teal'))?.ok, false)
  assert.equal(model.pending?.kind, 'create', 'throttled is uncertain')
  model.discardPending()
  assert.equal(model.pending, null)
  answer = rejected(403, 'FORBIDDEN', 'Only Owners, Head Admins and Admins can do this.')
  assert.deepEqual(await model.rename(TYPES.types[1]!, 'Revision 2'), { ok: false, message: 'Only Owners, Head Admins and Admins can do this.', uncertain: false, code: 'FORBIDDEN' })
  assert.equal(h.owner.forbidden, 0, 'an action-level 403 does not revalidate academy access')
})

test('type commands send one field each; the not-yet-created default changes through `default`', async () => {
  const h = harness((call) => call.method === 'GET' ? reads(call) : ok({}))
  const model = new CouponsModel(context, h.deps)
  await model.load()
  await model.createType('Summer', 'SUM', 'teal')
  await model.rename(TYPES.types[1]!, 'Revision 2')
  await model.changePrefix(TYPES.types[1]!, 'RV')
  await model.changePrefix(TYPES.types[0]!, 'REGU')
  await model.deleteType(TYPES.types[1]!)
  assert.equal(await model.deleteType(TYPES.types[0]!), null, 'the default is never deleted')
  assert.equal(await model.rename(TYPES.types[0]!, 'X'), null, 'the not-yet-created default has no id to rename')
  const writes = h.calls.filter((c) => c.method !== 'GET').map(({ method, path, body }) => ({ method, path: path.replace(`api/v1/academies/${A}/coupons`, ''), body }))
  assert.deepEqual(writes, [
    { method: 'POST', path: '/types', body: { year_id: YEAR, name: 'Summer', prefix: 'SUM', color: 'teal' } },
    { method: 'PATCH', path: `/types/${TYPE}`, body: { name: 'Revision 2' } },
    { method: 'PATCH', path: `/types/${TYPE}`, body: { prefix: 'RV' } },
    { method: 'PATCH', path: '/types/default', body: { prefix: 'REGU', year_id: YEAR } },
    { method: 'POST', path: `/types/${TYPE}/delete`, body: {} },
  ])
  assert.ok(h.calls.filter((c) => c.method !== 'GET').every((c) => typeof c.key === 'string' && c.key.length === 36))
})

test('without an open year nothing is generated or created', async () => {
  const h = harness((call) => call.path.endsWith('/types') ? ok({ manager: true, year: null, types: [] }) : ok(PAGE([])))
  const model = new CouponsModel(context, h.deps)
  await model.load()
  assert.equal(h.calls.at(-1)!.path, `api/v1/academies/${A}/coupons/batches?page=0`)
  assert.equal(await model.generate(TYPES.types[0]!, 5), null)
  assert.equal(await model.createType('A', 'AB', 'green'), null)
  assert.equal(h.calls.filter((c) => c.method !== 'GET').length, 0)
})

test('a batch loads its codes, revokes only unused codes and drops codes when closed', async () => {
  let revoke: Result<unknown> = ok({ revoked: true })
  const codes = [coupon('c1', 'unused'), coupon('c2', 'redeemed', { student_name: 'Laila', lesson_title: 'Waves' })]
  const h = harness((call) => call.method === 'POST' ? revoke : ok({ manager: true, codes }))
  const batch = new CouponBatchModel(context, 'b1', h.deps)
  await batch.load()
  assert.equal(h.calls[0]!.path, `api/v1/academies/${A}/coupons/batches/b1`)
  assert.equal(batch.manager, true)
  assert.equal(await batch.revoke(codes[1]!), null, 'redeemed codes are never revoked')
  assert.deepEqual(await batch.revoke(codes[0]!), { ok: true, value: { revoked: true } })
  assert.equal(h.calls.find((c) => c.method === 'POST')!.path, `api/v1/academies/${A}/coupons/codes/c1/revoke`)
  revoke = rejected(409, 'COUPON_UNAVAILABLE', 'This coupon is not available.')
  assert.deepEqual(await batch.revoke(codes[0]!), { ok: false, message: 'This coupon is not available.', uncertain: false, code: 'COUPON_UNAVAILABLE' })
  assert.equal(batch.pending, null)
  batch.dispose()
  assert.equal(batch.codes.length, 0)
})

test('presentation: prefixes, quantities, counts, filters, sharing and spoken codes', () => {
  assert.deepEqual(prefixTabs(TYPES.types), ['REG', 'REV'])
  assert.equal(normalizePrefix(' rev '), 'REV')
  assert.equal(normalizePrefix('R1'), null)
  assert.equal(normalizePrefix('ABCDE'), null)
  assert.equal(normalizeName('  '), null)
  assert.equal(normalizeName(' Summer '), 'Summer')
  assert.equal(parseQuantity('0'), null)
  assert.equal(parseQuantity('1000'), 1000)
  assert.equal(parseQuantity('1001'), null)
  assert.equal(parseQuantity('2.5'), null)
  assert.equal(typeKey({ id: null }), 'default')
  assert.equal(batchTitle({ type_name: 'Regular', prefix: 'OLD' }), 'Regular · OLD')
  assert.equal(batchCounts({ quantity: 1, redeemed: 0, revoked: 0 }), '1 coupon')
  assert.equal(batchCounts({ quantity: 10, redeemed: 2, revoked: 1 }), '10 coupons · 2 redeemed · 1 revoked')
  const codes = [coupon('c1', 'unused'), coupon('c2', 'redeemed', { student_name: 'Laila', lesson_title: 'Waves' }), coupon('c3', 'revoked'), coupon('c4', 'unused')]
  assert.deepEqual(filterCodes(codes, 'unused').map((c) => c.id), ['c1', 'c4'])
  assert.deepEqual(statusCounts(codes), { unused: 2, redeemed: 1, revoked: 1 })
  assert.equal(redemptionLine(codes[1]!), 'Laila · Waves')
  assert.equal(redemptionLine(codes[0]!), null)
  assert.deepEqual(unusedIds(codes), ['c1', 'c4'], 'only unused codes are shared')
  assert.deepEqual(unusedIds([codes[1]!, codes[2]!]), [])
  assert.equal(shareHeading('Edra Academy', 'Physics · Term 1'), 'Edra Academy · Physics · Term 1', 'a type name with middle dots stays whole')
  assert.equal(spokenCode('REG-AB7K-9M3R'), 'R E G, A B 7 K, 9 M 3 R')
})

test('Coupons opens from the Students stack without a student and returns to the open list', () => {
  const nav = new StudentsNavigator()
  nav.openProfile({ id: 'r1', name: 'Laila' })
  nav.openCoupons()
  nav.openCouponBatch({ id: 'b1', typeName: 'Regular', prefix: 'REG' })
  assert.deepEqual(nav.path.map((r) => r.kind), ['profile', 'coupons', 'couponBatch'])
  assert.ok(isCouponRoute(nav.path[1]!) && isCouponRoute(nav.path[2]!) && !isCouponRoute(nav.path[0]!))
  nav.openCoupons()
  assert.deepEqual(nav.path.map((r) => r.kind), ['profile', 'coupons'], 'opening Coupons again returns to it')
  assert.deepEqual(nav.recent.map((s) => s.id), ['r1'], 'coupons never enter Recently viewed')
  assert.equal(DEFAULT_BATCH_FILTER.prefix, null)
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
const gets = (h: { calls: Call[] }) => h.calls.filter((c) => c.method === 'GET').map((c) => c.path.replace(`api/v1/academies/${A}/coupons`, ''))

test('a generation answered by Retry after the sheet closed clears filters and refreshes once, with types when Regular was created', async () => {
  let answer: Result<unknown> = { ok: false, error: { kind: 'network' } }
  const h = harness((call) => call.method === 'POST' ? answer : reads(call))
  const model = new CouponsModel(context, h.deps)
  await model.load()
  await model.loadBatches({ search: 'ab7k', prefix: 'REV' })
  await model.generate(TYPES.types[0]!, 10)
  assert.equal(model.pending?.kind, 'generate')
  const key = h.calls.find((c) => c.method === 'POST')!.key
  const before = h.calls.length
  answer = ok({ batch_id: key, quantity: 10 })
  const outcome = await model.retry()
  assert.deepEqual(outcome, { ok: true, value: { batch_id: key, quantity: 10, type_name: 'Regular', prefix: 'REG' } })
  assert.deepEqual(model.filter, DEFAULT_BATCH_FILTER, 'filters are cleared at once, before the screen resets its search')
  await flush()
  const after = h.calls.slice(before)
  assert.equal(after.filter((c) => c.method === 'POST').length, 1, 'one replay with the same key')
  assert.equal(after.find((c) => c.method === 'POST')!.key, key)
  assert.deepEqual(gets({ calls: after }), ['/types', `/batches?year_id=${YEAR}&page=0`], 'the created Regular reloads types, then one unfiltered page')

  // A real type: only the unfiltered batch page, no type reload.
  await model.loadBatches({ search: 'x', prefix: null })
  answer = ok({ batch_id: 'k2', quantity: 5 })
  const start = h.calls.length
  assert.equal((await model.generate(TYPES.types[1]!, 5))?.ok, true)
  await flush()
  assert.deepEqual(gets({ calls: h.calls.slice(start) }), [`/batches?year_id=${YEAR}&page=0`])
})

test('a type change that removes the filtered prefix tab clears it and reloads the unfiltered page', async () => {
  let types: CouponTypes = TYPES
  const h = harness((call) => call.method === 'GET' ? (call.path.endsWith('/types') ? ok(types) : reads(call)) : ok({}))
  const model = new CouponsModel(context, h.deps)
  await model.load()
  await model.loadBatches({ search: 'ab', prefix: 'REV' })
  // Renaming keeps the prefix: the tab and filter stay.
  let start = h.calls.length
  await model.rename(TYPES.types[1]!, 'Revision 2')
  await flush()
  assert.equal(model.filter.prefix, 'REV')
  assert.deepEqual(gets({ calls: h.calls.slice(start) }), ['/types', `/batches?year_id=${YEAR}&q=ab&prefix=REV&page=0`])
  // Deleting the only REV type removes the tab: the filter is cleared and the search kept.
  types = { ...TYPES, types: [TYPES.types[0]!] }
  start = h.calls.length
  await model.deleteType(TYPES.types[1]!)
  await flush()
  assert.deepEqual(model.filter, { search: 'ab', prefix: null })
  assert.deepEqual(gets({ calls: h.calls.slice(start) }), ['/types', `/batches?year_id=${YEAR}&q=ab&page=0`])
})

test('cancelled reads keep valid data or end in a retryable failure, never a spinner', async () => {
  let mode: 'ok' | 'cancelled' = 'ok'
  const h = harness((call) => mode === 'cancelled' ? { ok: false, error: { kind: 'cancelled' } } : reads(call))
  const model = new CouponsModel(context, h.deps)
  mode = 'cancelled'
  await model.load()
  assert.deepEqual(model.typesState, { kind: 'failed', message: INTERRUPTED })
  mode = 'ok'
  await model.load()
  mode = 'cancelled'
  await model.load()
  assert.equal(model.typesState.kind, 'loaded', 'cancelled type refresh keeps the types')
  assert.equal(model.batchesState.kind, 'loaded', 'cancelled batch refresh keeps the rows')
  assert.equal(model.batches.length, 1)
  await model.loadBatches({ search: 'zz', prefix: null })
  assert.deepEqual(model.batchesState, { kind: 'failed', message: INTERRUPTED }, "another filter's rows are not shown as its answer")
  assert.equal(model.batches.length, 0)
  assert.equal(h.owner.forbidden + h.owner.unauthenticated, 0)

  const codes = [coupon('c1', 'unused')]
  const b = harness((call) => mode === 'cancelled' ? { ok: false, error: { kind: 'cancelled' } } : ok({ manager: true, codes }))
  const batch = new CouponBatchModel(context, 'b1', b.deps)
  await batch.load()
  assert.deepEqual(batch.state, { kind: 'failed', message: INTERRUPTED })
  mode = 'ok'
  await batch.load()
  mode = 'cancelled'
  await batch.load()
  assert.equal(batch.state.kind, 'loaded')
  assert.equal(batch.codes.length, 1)
})

test('lost authority drops codes: 401, 403 kept by revalidation, and an unstructured 403 on a command', async () => {
  let mode: 'ok' | 'forbidden' | 'signedOut' = 'ok'
  const codes = [coupon('c1', 'unused')]
  const h = harness((call) => mode === 'ok' ? (call.method === 'POST' ? ok({}) : ok({ manager: true, codes })) : { ok: false, error: { kind: mode === 'forbidden' ? 'forbidden' : 'unauthenticated' } })
  const batch = new CouponBatchModel(context, 'b1', h.deps)
  await batch.load()
  mode = 'signedOut'
  await batch.load()
  assert.equal(batch.codes.length, 0)
  assert.equal(batch.state.kind, 'failed')
  mode = 'ok'
  await batch.load()
  // The academy stays selected after revalidation (isCurrent is still true): a retryable failure, no codes.
  mode = 'forbidden'
  await batch.load()
  assert.deepEqual(batch.state, { kind: 'failed', message: 'You no longer have access to this academy.' })
  assert.equal(batch.codes.length, 0)
  assert.equal(batch.shareable(['c1']), null)
  mode = 'ok'
  await batch.load()
  mode = 'forbidden'
  const outcome = await batch.revoke(codes[0]!)
  assert.equal(outcome?.ok, false)
  await flush()
  assert.equal(batch.codes.length, 0, 'an unstructured 403 on revoke drops the codes')
  assert.equal(batch.state.kind, 'failed')
})

test('sharing re-checks the academy and the codes, keeps type names whole and reports failures without codes', async () => {
  let current = true
  let codes = [coupon('c1', 'unused'), coupon('c2', 'redeemed'), coupon('c3', 'unused')]
  const h = harness(() => ok({ manager: true, codes }), () => current)
  const batch = new CouponBatchModel(context, 'b1', h.deps)
  await batch.load()
  const sent: string[] = []
  const share = (action: string) => async (content: { message: string }) => { sent.push(content.message); return { action } }
  const heading = shareHeading('Edra', 'Physics · Term 1')
  assert.equal(await shareCodes(batch, ['c1', 'c3'], heading, share('sharedAction')), 'shared')
  assert.equal(sent.at(-1), 'Edra · Physics · Term 1\nREG-c1\nREG-c3')
  assert.equal(await shareCodes(batch, ['c1'], heading, share('dismissedAction')), 'dismissed', 'dismissing the sheet is the user\'s choice')
  assert.equal(await shareCodes(batch, ['c1'], heading, async () => { throw new Error('REG-c1') }), 'failed')
  assert.equal(await shareCodes(batch, ['c2'], heading, share('sharedAction')), 'stale', 'redeemed codes are never shared')
  // A code revoked by a refresh between the confirmation and the share sheet.
  codes = [coupon('c1', 'revoked'), coupon('c3', 'unused')]
  await batch.load()
  const before = sent.length
  assert.equal(await shareCodes(batch, ['c1', 'c3'], heading, share('sharedAction')), 'stale')
  current = false
  assert.equal(await shareCodes(batch, ['c3'], heading, share('sharedAction')), 'stale', 'another academy selection')
  current = true
  batch.dispose()
  assert.equal(await shareCodes(batch, ['c3'], heading, share('sharedAction')), 'stale', 'the batch closed')
  assert.equal(sent.length, before, 'nothing reached the share sheet')
})

test('copying the next code keeps its key until answered, remembers it and refreshes the counts', async () => {
  let answer: Result<unknown> = { ok: false, error: { kind: 'network' } }
  const h = harness((call) => call.method === 'POST' ? answer : reads(call))
  const model = new CouponsModel(context, h.deps)
  await model.load()
  const type = TYPES.types[1]!
  const first = await model.issue(type)
  assert.deepEqual(first, { ok: false, message: UNCERTAIN, uncertain: true })
  assert.equal(model.pending?.kind, 'issue')
  assert.equal(model.issuing, type)
  const sent = h.calls.at(-1)!
  assert.equal(sent.path, `api/v1/academies/${A}/coupons/types/${TYPE}/issue`)
  assert.deepEqual(sent.body, { reuse: false })
  assert.deepEqual(await model.issue(type), { ok: false, message: BUSY, uncertain: false }, 'another copy waits for the unconfirmed one')
  answer = ok({ reuse_required: false, coupon: { id: 'c1', batch_id: 'b1', display_code: 'REVI-AB7K-9M3R', reused: false } })
  const reads0 = h.calls.filter((c) => c.method === 'GET').length
  const retried = await model.retry()
  assert.equal(h.calls.filter((c) => c.method === 'POST').at(-1)!.key, sent.key, 'Retry answers the same code under the same key')
  assert.equal(retried?.ok, true)
  assert.deepEqual(model.lastCopied, { id: 'c1', batch_id: 'b1', display_code: 'REVI-AB7K-9M3R', type_name: 'Revision', prefix: 'REVI' })
  assert.equal(model.pending, null)
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(h.calls.filter((c) => c.method === 'GET').length, reads0 + 1, 'the types reload once for the new counts')
})

test('a full round asks before reusing; the confirmed reuse is a new request', async () => {
  const h = harness((call) => call.method === 'POST'
    ? (call.body as { reuse: boolean }).reuse ? ok({ reuse_required: false, coupon: { id: 'c9', batch_id: 'b1', display_code: 'REVI-X', reused: true } }) : ok({ reuse_required: true, unused: 3 })
    : reads(call))
  const model = new CouponsModel(context, h.deps)
  await model.load()
  const type = TYPES.types[1]!
  const asked = await model.issue(type)
  assert.deepEqual(asked, { ok: true, value: { reuse_required: true, unused: 3 } })
  assert.equal(model.lastCopied, null)
  const reused = await model.issue(type, true)
  assert.equal(reused?.ok && !reused.value.reuse_required && reused.value.coupon.reused, true)
  const posts = h.calls.filter((c) => c.method === 'POST')
  assert.notEqual(posts[0]!.key, posts[1]!.key)
  assert.equal(await model.issue(TYPES.types[0]!), null, 'the not-yet-created Regular has no codes to copy')
})

test('codes copied from a batch show at once and are recorded for the rotation', async () => {
  const h = harness((call) => call.method === 'POST' ? ok({ copied: 1 }) : ok({ manager: false, codes: [coupon('c1', 'unused'), coupon('c2', 'redeemed')] }))
  const model = new CouponBatchModel(context, 'b1', h.deps)
  await model.load()
  const marking = model.markCopied(['c1', 'c2'])
  assert.ok(model.codes.find((c) => c.id === 'c1')!.copied_at, 'copied before the answer')
  assert.equal(model.codes.find((c) => c.id === 'c2')!.copied_at, null, 'redeemed codes are never marked')
  assert.equal((await marking)?.ok, true)
  const post = h.calls.find((c) => c.method === 'POST')!
  assert.equal(post.path, `api/v1/academies/${A}/coupons/codes/copied`)
  assert.deepEqual(post.body, { coupon_ids: ['c1'] })
  assert.ok(post.key)
  assert.equal(await model.markCopied(['c2']), null, 'nothing unused, nothing sent')
})

test('presentation: tickets, unused counts, code search, copied counts and CSV', () => {
  assert.deepEqual(ticketState({ id: TYPE, unused: 3, available: 2 }, false), { icon: 'copy-01', hint: 'Copy next', disabled: false })
  assert.deepEqual(ticketState({ id: TYPE, unused: 3, available: 0 }, false), { icon: 'repeat', hint: 'Review reuse', disabled: false })
  assert.deepEqual(ticketState({ id: TYPE, unused: 0, available: 0 }, false), { icon: 'copy-01', hint: 'No unused codes', disabled: true })
  assert.deepEqual(ticketState({ id: null, unused: 0, available: 0 }, false).disabled, true)
  assert.deepEqual(ticketState({ id: TYPE, unused: 3, available: 2 }, true), { icon: 'tick-02', hint: 'Copied', disabled: false })
  assert.equal(batchUnused({ quantity: 25, redeemed: 2, revoked: 1 }), 22)
  const codes = [
    coupon('c1', 'unused', { display_code: 'REG-AB7K-9M3R', copied_at: '2026-12-20T10:00:00Z' }),
    coupon('c2', 'redeemed', { display_code: 'REG-CD7K-9M3R', student_name: 'Laila Hassan' }),
    coupon('c3', 'unused', { display_code: 'REG-EF7K-9M3R' }),
  ]
  assert.deepEqual(searchCodes(codes, 'all', 'ab7k 9m').map((c) => c.id), ['c1'], 'spaces and hyphens are ignored')
  assert.deepEqual(searchCodes(codes, 'all', 'laila').map((c) => c.id), ['c2'], 'redeemed students are searchable')
  assert.deepEqual(searchCodes(codes, 'unused', '').map((c) => c.id), ['c1', 'c3'])
  assert.equal(copiedCount(codes), 1)
  assert.equal(couponsCsv(codes), 'coupon,status\r\nREG-AB7K-9M3R,unused\r\nREG-CD7K-9M3R,redeemed\r\nREG-EF7K-9M3R,unused')
  assert.equal(csvName('REG', '2026-12-01T10:00:00Z'), 'coupons-reg-2026-12-01.csv')
  assert.equal(csvName('REV'), 'coupons-rev.csv')
})

test('the type form sends one command per changed field and the color of a new type with it', async () => {
  const h = harness((call) => call.method === 'GET' ? reads(call) : ok({}))
  const model = new CouponsModel(context, h.deps)
  await model.load()
  const revision = TYPES.types[1]!
  assert.equal((await model.saveType(revision, { name: 'Revision', prefix: 'REVI', color: 'rose' }))?.ok, true)
  assert.equal(h.calls.filter((c) => c.method !== 'GET').length, 0, 'nothing changed, nothing sent')
  await model.saveType(revision, { name: 'Finals', prefix: 'REVI', color: 'blue' })
  const writes = h.calls.filter((c) => c.method !== 'GET')
  assert.deepEqual(writes.map((c) => [c.path, c.body]), [
    [`api/v1/academies/${A}/coupons/types/${TYPE}`, { name: 'Finals' }],
    [`api/v1/academies/${A}/coupons/types/${TYPE}`, { color: 'blue' }],
  ])
  assert.notEqual(writes[0]!.key, writes[1]!.key)
  await model.saveType(TYPES.types[0]!, { name: 'Regular', prefix: 'REG', color: 'amber' })
  assert.deepEqual(h.calls.filter((c) => c.method !== 'GET').at(-1)!.body, { color: 'amber', year_id: YEAR }, 'the not-yet-created Regular colors through default')
  assert.equal(h.calls.filter((c) => c.method !== 'GET').at(-1)!.path, `api/v1/academies/${A}/coupons/types/default`)
  await model.createType('Summer', 'SUM', 'teal')
  assert.deepEqual(h.calls.filter((c) => c.method !== 'GET').at(-1)!.body, { year_id: YEAR, name: 'Summer', prefix: 'SUM', color: 'teal' })
})
