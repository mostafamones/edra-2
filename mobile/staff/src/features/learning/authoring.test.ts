// Run: node --test src/features/learning/authoring.test.ts
// Owner decision 2026-12-19: assignment and exam authoring stays on the web. The companion keeps lists, detail,
// marking, physical entry, announcement and managers' scoring corrections; it offers no way to create or edit them.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { LearningNavigator } from './navigation.ts'

const src = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, src), 'utf8')
function sources(dir: string): string[] {
  const root = new URL(dir, src)
  return readdirSync(root).flatMap((name) => {
    const path = `${dir}${name}`
    if (statSync(new URL(path, src)).isDirectory()) return sources(`${path}/`)
    return /\.tsx?$/.test(name) && !name.endsWith('.test.ts') ? [path] : []
  })
}

test('assessment detail routes stay callable from Learning', () => {
  const nav = new LearningNavigator()
  nav.push({ kind: 'exam', examId: 'e1', title: 'Unit test' })
  nav.push({ kind: 'examStudent', examId: 'e1', recordId: 'r1', title: 'Amal' })
  assert.deepEqual(nav.path.map((r) => r.kind), ['exam', 'examStudent'])
  nav.pop(0)
  nav.push({ kind: 'create' }) // lesson creation is unchanged
  assert.equal(nav.path[0]!.kind, 'create')
})

test('no assignment or exam authoring screens, routes, models or API calls remain', () => {
  for (const gone of ['features/learning/exams/ExamEditor.tsx', 'features/learning/exams/editor.ts', 'features/learning/exams/authoring.ts', 'features/learning/assignments']) {
    assert.equal(existsSync(new URL(gone, src)), false, gone)
  }
  const files = [...sources('features/learning/'), ...sources('features/assignments/'), 'app/EdraApp.tsx']
  const banned = [
    /examEditor|assignmentEditor|ExamEditor|AssignmentEditor|DraftEditor/,
    /'New exam'|'New assignment'|"New exam"|"New assignment"|'Edit exam'|'Edit assignment'/,
    // Authoring and lifecycle endpoints: create, edit, schedule, archive, close/reopen.
    /api\/v1\/academies\/\$\{[^}]+\}\/(exams|assignments)['`](?!\?)|\/(availability|archive|state)['`]/,
    /\.patch(<[^>]*>)?\(`api\/v1\/(exams|assignments)\/\$\{[^}]+\}`/,
  ]
  for (const file of files) {
    const text = read(file)
    for (const pattern of banned) assert.equal(pattern.test(text), false, `${file} matches ${pattern}`)
  }
})

test('the Learning add button creates lessons only', () => {
  const app = read('app/EdraApp.tsx')
  const button = app.slice(app.indexOf("selected && learning.segment === 'lessons'"), app.indexOf('routes={[', app.indexOf("selected && learning.segment === 'lessons'")))
  assert.match(button, /accessibilityLabel="New lesson"/)
  assert.match(button, /kind: 'create'/)
})
