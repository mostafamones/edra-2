// Run: node --test mobile/staff/src/app/*.test.ts (Node ≥ 22.18, no dependencies).
// The real AcademiesController, sessions/assignments models and ApiClient over a routed fake fetch.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiClient } from '../core/api.ts'
import { AccountScope } from '../core/ownership.ts'
import type { MarkingModel } from '../features/assignments/marking.ts'
import type { LiveSession } from '../features/sessions/contract.ts'
import type { LateAfterStore } from '../features/sessions/detail.ts'
import { academyIcon, Shell } from './shell.ts'

const tick = async (n = 20) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r))
}

const academy = (id: string) => ({ id, name: `Academy ${id}`, slug: id, icon: 'book', role: 'instructor' })
const live = (id: string, academyId = 'a'): LiveSession => ({
  id, academy_id: academyId, academy_name: `Academy ${academyId}`, schedule_title: 'Physics', group_name: null, level_name: null,
  track_name: null, location: null, state: 'live', started_at: '2026-11-19T08:00:00Z', started_by_name: null,
  auto_end_at: '2026-11-19T10:00:00Z', roster_count: 0,
})

const summary = (id: string, state = 'active') => ({ id, title: id, dueAt: null, state, maxScore: '10', recipientCount: 1 })

function setup(options: { remembered?: string | null } = {}) {
  const requests: string[] = []
  const server = {
    academies: [academy('a'), academy('b')],
    status: new Map<string, number>(),
    started: null as LiveSession | null,
    chats: [] as unknown[],
    /** Per-academy inboxes; others answer with `chats`. */
    inbox: {} as Record<string, unknown[]>,
  }
  const fetch = async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.replace(/^\//, '')
    requests.push(`${init.method} ${path}`)
    const status = [...server.status].find(([prefix]) => path.startsWith(prefix))?.[1]
    if (status) return new Response(JSON.stringify({ error: { code: 'X', message: 'm' } }), { status })
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
    if (path === 'api/v1/academies') return json({ academies: server.academies })
    if (/sessions$/.test(path) && init.method === 'GET') return json({ sessions: [], next_cursor: null })
    if (/sessions$/.test(path) && init.method === 'POST') return json({ session: server.started })
    if (path.includes('/schedules')) return json({ schedules: [], next_offset: null, academic_year: null, time_zone: 'Africa/Cairo' })
    if (path.includes('/assignments')) return json({ total: 0, assignments: [] })
    if (/\/home$/.test(path)) return json({ year: 2026, as_of: 'x', attention_count: 0, students: { total: 3, online: 0, levels: [] }, attention: [], today: [] })
    if (/\/concerns$/.test(path)) return json({ has_more: false, concerns: server.inbox[path.split('/')[3]] ?? server.chats })
    return new Response('{}', { status: 404 })
  }
  let id = 0
  const client = new ApiClient({ origin: 'https://api.example.test/', auth: { accessToken: async () => 'token' }, fetch, newId: () => `id-${++id}` })
  const scope = new AccountScope()
  const signOuts: string[] = []
  const auth = {
    signOut: async () => void signOuts.push('user'),
    signOutFrom: async (s: AccountScope) => void signOuts.push(s === scope && s.isActive ? 'scope' : 'stale'),
  }
  const writes: string[] = []
  // Two academies are granted, so a remembered choice selects one (otherwise the account would be asked).
  const selection = { read: () => (options.remembered === undefined ? 'a' : options.remembered), write: (a: string) => void writes.push(a), clear: () => {} }
  const late = new Map<string, Map<string, number>>()
  const lateDeadlines = (academyId: string): LateAfterStore => {
    const store = late.get(academyId) ?? late.set(academyId, new Map()).get(academyId)!
    return { get: (s) => store.get(s), set: (s, m) => void store.set(s, m) }
  }
  const shell = new Shell({ auth, scope, client, selection, services: { fetch, newId: () => `key-${++id}`, lateDeadlines } })
  const count = (pattern: string) => requests.filter((r) => r === pattern).length
  return { shell, server, requests, count, scope, signOuts, writes, late }
}

test('mount selects the remembered granted academy and loads every academy-scoped list for it', async () => {
  const { shell, requests, writes, count } = setup({ remembered: 'b' })
  await shell.academies.load()
  await tick()
  assert.equal(shell.academies.selected?.id, 'b')
  assert.deepEqual(writes, ['b'])
  assert.ok(requests.includes('GET api/v1/academies/b/sessions'))
  // Deduplicated startup: 1 timetable schedules fetch (directory loads lazily on Teaching > Schedules) and 1 active assignments fetch shared by Home.
  assert.equal(count('GET api/v1/academies/b/schedules'), 1)
  assert.equal(count('GET api/v1/academies/b/assignments'), 1)
  assert.equal(shell.sessions.state.kind, 'loaded')
  assert.equal(shell.assignments.state.status, 'loaded')
  assert.equal(shell.activeAssignments.state.status, 'loaded')
  // Switching to Teaching > Schedules lazily loads the archived-inclusive directory.
  shell.setTeachingView('schedules')
  await tick()
  assert.equal(count('GET api/v1/academies/b/schedules'), 2)
})

test("the Assessments tab's status filter leaves Home's active list alone", async () => {
  const { shell } = setup({ remembered: 'b' })
  await shell.academies.load()
  await tick()
  await shell.assignments.setFilter('closed')
  assert.deepEqual([shell.assignments.filter, shell.activeAssignments.filter], ['closed', 'active'])
  assert.equal(shell.activeAssignments.state.status, 'loaded')
})

test('the shell opens on Home', async () => {
  const { shell } = setup()
  assert.equal(shell.tab, 'home')
  await shell.academies.load()
  await tick()
  assert.equal(shell.tab, 'home')
})

test("Home's Tomorrow opens Teaching's agenda on that day; the Live Sessions shortcut and an academy change go back to today", async () => {
  const { shell } = setup()
  await shell.academies.load()
  await tick()
  shell.openSession(live('s1'))
  shell.showAgenda('2026-12-23')
  assert.equal(shell.tab, 'teaching')
  assert.equal(shell.teachingView, 'agenda')
  assert.deepEqual(shell.sessionsPath, [])
  assert.equal(shell.agendaRequests, 1)
  assert.equal(shell.agendaDay, '2026-12-23')
  shell.showLiveSessions()
  assert.equal(shell.agendaRequests, 2)
  assert.equal(shell.agendaDay, null)
  shell.showAgenda('2026-12-23')
  assert.equal(shell.chooseAcademy('b'), null)
  assert.equal(shell.agendaDay, null)
})

test('an academy change stays on the current tab, clears academy histories and the start flow; reselection keeps them', async () => {
  const { shell, requests } = setup()
  await shell.academies.load()
  await tick()
  shell.openSession(live('s1'))
  shell.openAssignment(summary('as1'))
  shell.start.presentPicker()

  assert.equal(shell.chooseAcademy('a'), null)
  assert.equal(shell.sessionsPath.length, 1)
  assert.equal(shell.assignment?.id, 'as1')
  assert.equal(shell.tab, 'assessments')

  shell.openSettings()
  assert.equal(shell.chooseAcademy('b'), null)
  assert.equal(shell.tab, 'assessments')
  assert.deepEqual(shell.sessionsPath, [])
  assert.equal(shell.assignment, null)
  assert.equal(shell.settingsOpen, true, 'Settings is account-level and stays open')
  assert.equal(shell.start.isPickerPresented, false)
  await tick()
  assert.ok(requests.includes('GET api/v1/academies/b/sessions'))
  assert.equal(shell.assignments.context?.academyId, 'b')
})

test('tab histories are independent; popping to the root refreshes the live list', async () => {
  const { shell, count } = setup()
  await shell.academies.load()
  await tick()
  shell.openSession(live('s1'))
  shell.openSession(live('s2'))
  shell.selectTab('assessments')
  shell.selectTab('teaching')
  assert.deepEqual(shell.sessionsPath.map((r) => r.session?.id), ['s1', 's2'])
  const before = count('GET api/v1/academies/a/sessions')
  shell.popSessions(1)
  await tick()
  assert.equal(count('GET api/v1/academies/a/sessions'), before)
  shell.popSessions(0)
  await tick()
  assert.equal(count('GET api/v1/academies/a/sessions'), before + 1)
})

test('an acknowledged start pushes the server session on Sessions, replacing the history', async () => {
  const { shell, server } = setup()
  await shell.academies.load()
  await tick()
  shell.openSession(live('old'))
  shell.selectTab('assessments')
  server.started = live('new')
  shell.start.presentPicker()
  const context = shell.academies.context!
  await shell.start.start({ id: 'sch', title: 'Physics' } as never, 'Academy a', context)
  await tick()
  assert.equal(shell.tab, 'teaching')
  assert.deepEqual(shell.sessionsPath.map((r) => r.session?.id), ['new'])
  assert.equal(shell.start.destination, null)
  // The same session pushed again is a new screen.
  shell.openSession(live('new'))
  assert.notEqual(shell.sessionsPath[0]!.key, shell.sessionsPath[1]!.key)
})

test('401 signs out only this scope; 403 revalidates academies and a revoked academy resets the shell', async () => {
  const { shell, server, signOuts, count } = setup()
  await shell.academies.load()
  await tick()
  shell.openSession(live('s1'))

  server.status.set('api/v1/academies/a/sessions', 401)
  await shell.sessions.load(shell.academies.context)
  await tick()
  assert.deepEqual(signOuts, ['scope'])

  server.status.set('api/v1/academies/a/sessions', 403)
  server.academies = [academy('b')]
  const loads = count('GET api/v1/academies')
  await shell.sessions.load(shell.academies.context)
  await tick()
  assert.equal(count('GET api/v1/academies'), loads + 1)
  assert.equal(shell.academies.selected?.id, 'b')
  assert.deepEqual(shell.sessionsPath, [])
})

test('foreground revalidates access and refreshes live sessions only for an unchanged academy', async () => {
  const { shell, server, count } = setup()
  await shell.academies.load()
  await tick()
  const sessionsA = count('GET api/v1/academies/a/sessions')
  const profiles = count('GET api/v1/me')
  await shell.foreground()
  await tick()
  assert.equal(count('GET api/v1/academies/a/sessions'), sessionsA + 1)
  assert.equal(count('GET api/v1/me'), profiles + 1)

  server.academies = [academy('b')]
  await shell.foreground()
  await tick()
  assert.equal(count('GET api/v1/academies/a/sessions'), sessionsA + 1)
  assert.equal(shell.academies.selected?.id, 'b')
})

function dirtyMarking(saves: boolean) {
  const marking = {
    hasChanges: true, needsLeaveConfirmation: true, isBusy: false, canRequestSave: true, saved: 0, discarded: 0,
    save: async () => (marking.saved++, saves), discard: () => void marking.discarded++,
  }
  return marking
}

test('a request in flight or an unconfirmed work status also guards a switch; Discard waits for the answer', async () => {
  const { shell } = setup()
  await shell.academies.load()
  await tick()
  const marking = Object.assign(dirtyMarking(true), { hasChanges: false, needsLeaveConfirmation: false, isBusy: true, canRequestSave: false })
  shell.assignments.activeMarking = marking as unknown as MarkingModel
  assert.equal(shell.assignments.switchNeedsConfirmation, true)
  const guard = shell.chooseAcademy('b')!
  guard.discard()
  assert.equal(marking.discarded, 0, 'an in-flight request is never dropped')
  assert.equal(shell.academies.selected?.id, 'a')
  // Answered but unconfirmed (work status): leaving is a deliberate choice.
  marking.isBusy = false
  marking.needsLeaveConfirmation = true
  assert.equal(shell.assignments.switchNeedsConfirmation, true)
  shell.chooseAcademy('b')!.discard()
  assert.equal(marking.discarded, 1)
  assert.equal(shell.academies.selected?.id, 'b')
})

test('an unconfirmed work status switch: Retry switches once acknowledged; a stale dialog changes nothing', async () => {
  const { shell } = setup()
  await shell.academies.load()
  await tick()
  let answer = false
  const marking = Object.assign(dirtyMarking(true), { hasChanges: false, needsLeaveConfirmation: true, canRequestSave: false, retries: 0 })
  Object.assign(marking, { retryWork: async () => (marking.retries++, answer) })
  shell.assignments.activeMarking = marking as unknown as MarkingModel
  const guard = shell.chooseAcademy('b')!
  assert.equal(guard.kind, 'work')
  await guard.save() // not a marks dialog
  assert.equal(marking.saved, 0)
  await guard.retryWork()
  assert.equal(marking.retries, 1)
  assert.equal(shell.academies.selected?.id, 'a', 'still unconfirmed: the academy stays')
  // A retry now in flight: the dialog opened earlier can neither drop nor repeat it.
  marking.isBusy = true
  guard.discard()
  await guard.retryWork()
  assert.deepEqual([marking.discarded, marking.retries], [0, 1])
  assert.equal(shell.chooseAcademy('b')!.kind, 'busy')
  marking.isBusy = false
  answer = true
  await shell.chooseAcademy('b')!.retryWork()
  assert.equal(shell.academies.selected?.id, 'b')
})

test('switching away from unsaved marks asks first: Discard switches, Save switches only after an acknowledged save', async () => {
  const { shell } = setup()
  await shell.academies.load()
  await tick()

  let marking = dirtyMarking(true)
  shell.assignments.activeMarking = marking as unknown as MarkingModel
  const guard = shell.chooseAcademy('b')!
  assert.equal(guard.academy.id, 'b')
  assert.equal(shell.academies.pendingAcademy, null, 'a dismissed dialog leaves nothing pending')
  assert.equal(shell.academies.selected?.id, 'a')
  guard.discard()
  assert.equal(marking.discarded, 1)
  assert.equal(shell.assignments.activeMarking, null)
  assert.equal(shell.academies.selected?.id, 'b')

  marking = dirtyMarking(false)
  shell.assignments.activeMarking = marking as unknown as MarkingModel
  await shell.chooseAcademy('a')!.save()
  assert.equal(marking.saved, 1)
  assert.equal(shell.academies.selected?.id, 'b', 'a failed save keeps the academy')

  marking = dirtyMarking(true)
  shell.assignments.activeMarking = marking as unknown as MarkingModel
  await shell.chooseAcademy('a')!.save()
  assert.equal(shell.academies.selected?.id, 'a')
})

test('a switch guard does nothing once the academy changed meanwhile (Keep editing is no action)', async () => {
  const { shell, server } = setup()
  server.academies = [academy('a'), academy('b'), academy('c')]
  await shell.academies.load()
  await tick()
  const marking = dirtyMarking(true)
  shell.assignments.activeMarking = marking as unknown as MarkingModel
  const guard = shell.chooseAcademy('b')!
  shell.academies.select('c')
  guard.discard()
  await guard.save()
  assert.equal(marking.discarded, 0)
  assert.equal(marking.saved, 0)
  assert.equal(shell.academies.selected?.id, 'c')
})

test('late deadlines persist per academy of the opened session', async () => {
  const { shell, late } = setup()
  await shell.academies.load()
  await tick()
  late.set('a', new Map([['s1', 7]]))
  const model = shell.makeSessionModel(live('s1'))
  assert.equal(model.lateAfterMinutes, 7)
  model.setLateAfter(12)
  assert.equal(late.get('a')?.get('s1'), 12)
  assert.equal(shell.makeSessionModel(live('s1', 'b')).lateAfterMinutes, 0)
})

test('a session screen stops being current when the academy changes or the scope ends', async () => {
  const { shell, scope } = setup()
  await shell.academies.load()
  await tick()
  const model = shell.makeSessionModel(live('s1'))
  const isCurrent = (model as unknown as { deps: { isCurrent: () => boolean } }).deps.isCurrent
  assert.equal(isCurrent(), true)
  shell.academies.select('b')
  assert.equal(isCurrent(), false)
  const next = (shell.makeSessionModel(live('s2', 'b')) as unknown as { deps: { isCurrent: () => boolean } }).deps.isCurrent
  scope.end()
  assert.equal(next(), false)
})

test('Settings opens from Home, a user pop closes it, and Sign out works with zero academies', async () => {
  const { shell, server, signOuts } = setup()
  server.academies = []
  await shell.academies.load()
  await tick()
  assert.equal(shell.academies.selected, null)
  shell.openSettings()
  assert.equal(shell.settingsOpen, true)
  shell.popHome(1)
  assert.equal(shell.settingsOpen, true)
  shell.popHome(0)
  assert.equal(shell.settingsOpen, false)
  shell.openSettings()
  shell.signOut()
  assert.deepEqual(signOuts, ['user'])
})

test("Settings from a page's top bar opens over that tab; a chat from its bell returns there on back", async () => {
  const { shell } = setup()
  await shell.academies.load()
  await tick()
  shell.selectTab('students')
  shell.openSettingsOn('students')
  assert.equal(shell.tab, 'students', 'Settings opens over the current tab')
  assert.equal(shell.settingsTab, 'students')
  assert.equal(shell.settingsOpen, true)
  assert.equal(shell.homePath.length, 0)
  shell.closeSettings()
  assert.equal(shell.settingsTab, null)
  assert.equal(shell.tab, 'students')

  shell.openSettingsOn('home')
  assert.equal(shell.homePath[0]?.kind, 'settings', "Home's picture keeps Settings on Home")
  shell.popHome(0)

  shell.selectTab('concerns')
  shell.openChat({ id: 'c1' } as Parameters<typeof shell.openChat>[0], 'concerns')
  assert.equal(shell.tab, 'home')
  shell.popHome(0)
  assert.equal(shell.tab, 'concerns', 'back from a bell chat lands where it was opened')

  shell.openChat({ id: 'c2' } as Parameters<typeof shell.openChat>[0], 'students')
  shell.selectTab('teaching')
  shell.selectTab('home')
  shell.popHome(0)
  assert.equal(shell.tab, 'home', 'a tab chosen by hand forgets the remembered return')
})

test('Settings over a tab closes when the shell leaves that tab, so records never open beneath it', async () => {
  const { shell } = setup()
  await shell.academies.load()
  await tick()
  shell.selectTab('teaching')
  shell.openSettingsOn('teaching')
  shell.openAccountPage('profile')
  assert.equal(shell.accountPath.length, 1)
  shell.selectTab('students')
  assert.equal(shell.settingsTab, null, 'leaving the tab closes its Settings')
  assert.deepEqual(shell.accountPath, [], 'and its account pages')
  assert.equal(shell.settingsOpen, false)

  shell.openSettingsOn('students')
  shell.openAssignment(summary('as1'))
  assert.equal(shell.tab, 'assessments')
  assert.equal(shell.settingsTab, null, 'a programmatic tab change closes it too')

  shell.openSettingsOn('assessments')
  shell.showSession(live('s1'))
  assert.equal(shell.settingsTab, null)
  shell.openSettingsOn('teaching')
  shell.showAgenda(null)
  assert.equal(shell.settingsTab, 'teaching', 'staying on the same tab keeps it')
  shell.openChat({ id: 'c1' } as Parameters<typeof shell.openChat>[0], 'teaching')
  assert.equal(shell.settingsTab, null, 'a bell chat moves to Home and closes it')
})

test('only one Settings is open, and a fresh one starts without earlier account pages', async () => {
  const { shell } = setup()
  await shell.academies.load()
  await tick()
  shell.selectTab('students')
  shell.openSettingsOn('students')
  shell.openAccountPage('phone')
  shell.openSettingsOn('students')
  assert.deepEqual(shell.accountPath, [], 'reopening Settings never restores Phone number')

  shell.openSettings()
  assert.equal(shell.settingsTab, null, "Home's Settings replaces the one over Students")
  assert.equal(shell.homePath[0]?.kind, 'settings')
  shell.openAccountPage('notifications')

  shell.selectTab('concerns')
  shell.openSettingsOn('concerns')
  assert.equal(shell.homePath.length, 0, 'Settings over Concerns replaces the one on Home')
  assert.deepEqual(shell.accountPath, [])
  assert.equal(shell.settingsTab, 'concerns')
})

test('Home opens a session on Sessions with only that session, and an assignment on Assessments', async () => {
  const { shell } = setup()
  await shell.academies.load()
  await tick()
  shell.openSession(live('s1'))
  shell.openSession(live('s2'))
  shell.showSession(live('s3'))
  assert.equal(shell.tab, 'teaching')
  assert.deepEqual(shell.sessionsPath.map((r) => r.session?.id), ['s3'])

  shell.selectTab('home')
  shell.openAssignment(summary('as1'))
  assert.equal(shell.tab, 'assessments')
  assert.equal(shell.assignment?.id, 'as1')
  shell.openAssignment(null)
  assert.equal(shell.assignment, null)
  assert.equal(shell.tab, 'assessments')
})

test('academy icons map like the SwiftUI app', () => {
  assert.equal(academyIcon('science'), 'hugeicons-microscope')
  assert.equal(academyIcon('constructor'), 'hugeicons-school-01')
})

test('Home loads the overview and recent chats for the selected academy and drops them on a switch', async () => {
  const { shell, server, requests } = setup()
  server.chats = [{ id: 'c1', title: 'Exam week', direct: false, pinned: false, unread: 2, unread_mentions: 0, participants: [] }]
  await shell.academies.load()
  await tick()
  assert.ok(requests.includes('GET api/v1/academies/a/home'))
  assert.ok(requests.includes('GET api/v1/academies/a/concerns'))
  assert.equal(shell.home.value?.studentsTotal, 3)
  assert.equal(shell.chats.value?.[0].id, 'c1')

  shell.openChat(shell.chats.value![0])
  assert.equal(shell.homePath[0].kind, 'conversation')
  shell.academies.select('b')
  // The other academy's chat closes and its data is gone before the new load answers.
  assert.deepEqual(shell.homePath, [])
  assert.equal(shell.chats.value, null)
  assert.equal(shell.home.value, null)
  await tick()
  assert.ok(requests.includes('GET api/v1/academies/b/home'))
  assert.equal(shell.home.context?.academyId, 'b')
})

test('a conversation from another academy selection cannot commit', async () => {
  const { shell, server } = setup()
  server.chats = [{ id: 'c1', title: 'Exam week', direct: false, pinned: false, unread: 0, unread_mentions: 0, participants: [] }]
  await shell.academies.load()
  await tick()
  const model = shell.makeConversation(shell.chats.value![0])!
  const load = model.load()
  shell.academies.select('b')
  await load
  assert.deepEqual(model.messages, [])
  assert.equal(model.state.kind, 'loading')
})

test('Home adds private chats from other academies and reads them under their own academy', async () => {
  const { shell, server, requests } = setup()
  const direct = (id: string) => ({ id, title: 'Direct message', direct: true, pinned: false, unread: 0, unread_mentions: 0, updated_at: '2026-01-01', participants: [] })
  server.inbox = { a: [direct('mine')], b: [direct('away'), { ...direct('group'), direct: false }] }
  await shell.academies.load()
  await tick()
  assert.deepEqual(shell.otherChats.value.map((c) => [c.id, c.academyId]), [['away', 'b']])

  const model = shell.makeConversation(shell.otherChats.value[0])!
  await model.load()
  assert.ok(requests.includes('GET api/v1/academies/b/concerns/away/messages'))
  // It still belongs to the selection it was opened in.
  const again = shell.makeConversation(shell.otherChats.value[0])!
  const load = again.load()
  shell.academies.select('b')
  await load
  assert.equal(again.state.kind, 'loading')
})

test('a 403 on Home reads revalidates academies without signing out', async () => {
  const { shell, server, count, signOuts } = setup()
  await shell.academies.load()
  await tick()
  const before = count('GET api/v1/academies')
  server.status.set('api/v1/academies/a/home', 403)
  await shell.home.load(shell.academies.context)
  await tick()
  assert.equal(shell.home.value, null)
  assert.equal(count('GET api/v1/academies'), before + 1)
  assert.deepEqual(signOuts, [])
})
