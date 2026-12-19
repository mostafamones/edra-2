import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiClient } from '../core/api.ts'
import { AccountScope } from '../core/ownership.ts'
import type { LateAfterStore } from '../features/sessions/detail.ts'
import { Shell } from './shell.ts'

function createShell() {
  const fetch = async () => new Response(JSON.stringify({ academies: [] }), { status: 200 })
  let id = 0
  const client = new ApiClient({ origin: 'https://api.example.test/', auth: { accessToken: async () => 'token' }, fetch, newId: () => `id-${++id}` })
  const scope = new AccountScope()
  const auth = { signOut: async () => {}, signOutFrom: async () => {} }
  const selection = { read: () => null, write: () => {}, clear: () => {} }
  const lateDeadlines = (): LateAfterStore => ({ get: () => undefined, set: () => {} })
  return new Shell({ auth, scope, client, selection, services: { fetch, newId: () => `key-${++id}`, lateDeadlines } })
}

test('showLiveSessions opens Teaching Agenda root while ordinary tab selection preserves Teaching state', () => {
  const shell = createShell()
  shell.selectTab('teaching')
  shell.openPage({ kind: 'group', groupId: 'g1', name: 'Group A' })
  assert.equal(shell.tab, 'teaching')
  assert.equal(shell.sessionsPath.length, 1)
  assert.equal(shell.agendaRequests, 0)

  // Ordinary tab navigation away and back keeps Teaching's pushed page and sub-view untouched.
  shell.selectTab('home')
  shell.selectTab('teaching')
  assert.equal(shell.sessionsPath.length, 1)
  assert.equal(shell.agendaRequests, 0)

  // Home's Live Sessions shortcut switches to Teaching, pops pushed pages, and requests Agenda.
  shell.selectTab('home')
  shell.showLiveSessions()
  assert.equal(shell.tab, 'teaching')
  assert.equal(shell.sessionsPath.length, 0)
  assert.equal(shell.agendaRequests, 1)
})
