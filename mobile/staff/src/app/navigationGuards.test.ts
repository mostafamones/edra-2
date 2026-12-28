// Run: node --test mobile/staff/src/app/navigationGuards.test.ts (Node ≥ 22.18, no dependencies).
// Navigation that would drop unsaved edits, sheets that change detent, and the shell wiring around them.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { NO_SHEET, presentSheet, sheetDismissed, type SheetHandoff } from '../design/sheetHandoff.ts'
import { afterDiscarding, UnsavedEdits } from '../design/unsavedEdits.ts'
import type { Dialog } from '../features/sessions/screens/platform.ts'
import { isFullScreenStudentRoute, type StudentRoute } from '../features/students/navigation.ts'

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), 'utf8')

test('an editor counts as unsaved only while mounted and dirty', () => {
  const edits = new UnsavedEdits()
  let dirty = false
  const unregister = edits.register(() => dirty)
  assert.equal(edits.any, false)
  dirty = true
  assert.equal(edits.any, true)
  unregister()
  assert.equal(edits.any, false, 'an unmounted editor no longer holds navigation')
})

test('navigation that would drop unsaved edits asks first; Discard continues and Keep editing stays', () => {
  const edits = new UnsavedEdits()
  const dialogs: Dialog[] = []
  let ran = 0
  const proceed = () => void ran++
  afterDiscarding(proceed, (d) => void dialogs.push(d), edits)
  assert.equal(ran, 1, 'nothing unsaved: no question')

  edits.register(() => true)
  afterDiscarding(proceed, (d) => void dialogs.push(d), edits, false)
  assert.equal(ran, 2, 'unsaved edits this navigation keeps: no question')

  afterDiscarding(proceed, (d) => void dialogs.push(d), edits)
  assert.equal(ran, 2)
  assert.equal(dialogs.length, 1)
  const [dialog] = dialogs
  assert.equal(dialog.title, 'Discard your changes?')
  assert.deepEqual(dialog.actions.map((a) => [a.title, a.role]), [['Discard changes', 'destructive'], ['Keep editing', 'cancel']])
  dialog.actions.find((a) => a.role === 'cancel')?.onPress?.()
  assert.equal(ran, 2, 'Keep editing leaves everything where it was')
  dialog.actions.find((a) => a.role === 'destructive')?.onPress?.()
  assert.equal(ran, 3)
})

test('a page in another detent waits for the open sheet to close instead of resizing it', () => {
  type Page = { kind: 'add' } | { kind: 'item' } | { kind: 'uploads' }
  const detentOf = (page: Page) => (page.kind === 'uploads' ? 'large' : 'medium')
  const add: Page = { kind: 'add' }
  const item: Page = { kind: 'item' }
  const uploads: Page = { kind: 'uploads' }
  let state: SheetHandoff<Page> = NO_SHEET
  state = presentSheet(state, add, detentOf)
  assert.deepEqual(state, { shown: add, pending: null })
  state = presentSheet(state, item, detentOf)
  assert.deepEqual(state, { shown: item, pending: null }, 'same detent: replaced in place')
  state = presentSheet(state, uploads, detentOf)
  assert.deepEqual(state, { shown: null, pending: uploads }, 'the medium sheet closes first')
  state = presentSheet(state, uploads, detentOf)
  assert.deepEqual(state, { shown: null, pending: uploads }, 'a repeat while closing keeps waiting')
  state = sheetDismissed(state)
  assert.deepEqual(state, { shown: uploads, pending: null }, 'its dismissal presents the large sheet')
  state = sheetDismissed(state)
  assert.deepEqual(state, NO_SHEET, 'a swipe down closes')
  assert.deepEqual(presentSheet({ shown: uploads, pending: null }, null, detentOf), NO_SHEET)
})

test('features with pages in two detents present one sheet per detent', () => {
  for (const file of ['../features/learning/LessonEditor.tsx', '../features/coupons/CouponsScreen.tsx']) {
    const source = read(file)
    assert.match(source, /useSheetHandoff</, `${file} hands off between detents`)
    assert.doesNotMatch(source, /detent=\{[^}]*\? 'large' : 'medium'\}/, `${file} never switches one live sheet's detent`)
  }
})

test('Android hides the shell bar over every full-screen marking route on the Students stack', () => {
  const route = (kind: StudentRoute['kind']) => ({ key: kind, kind }) as unknown as StudentRoute
  assert.equal(isFullScreenStudentRoute(route('assignment')), true)
  assert.equal(isFullScreenStudentRoute(route('examStudent')), true)
  assert.equal(isFullScreenStudentRoute(route('profile')), false)
  const app = read('./EdraApp.tsx')
  assert.match(app, /modal: isFullScreenStudentRoute\(route\)/)
  assert.match(app, /Platform\.OS === 'android' && students\.path\.some\(isFullScreenStudentRoute\)/)
})

test('an unavailable schedule editor keeps a way out', () => {
  const page = read('../features/teaching/TeachingPage.tsx')
  assert.match(page, /if \(page\.scheduleId && !schedule\) return <UnavailableEditor /)
  assert.match(page, /<platform\.Header title="Edit schedule" leading=\{\{ title: 'Close', role: 'cancel', onPress: onClose \}\} \/>/)
  assert.match(page, /useEditorGuard\(\{ dirty: false, onLeave: onClose/, 'Android back leaves too')
})

test('a student opened from a group roster has the Students tab profile: notes, assessments and read-ahead', () => {
  const page = read('../features/teaching/TeachingPage.tsx')
  assert.match(page, /<StudentProfile \{\.\.\.studentProfile\} /)
  const app = read('./EdraApp.tsx')
  assert.match(app, /studentProfile=\{studentProfileExtras\(context, shell\.tab === 'teaching' && index === shell\.sessionsPath\.length - 1 && !shell\.settingsTab, false\)\}/)
  assert.match(app, /<StudentProfile key=\{route\.key\} \{\.\.\.studentProfileExtras\(context, index === students\.path\.length - 1, true\)\}/)
  // Off the Students stack, assessments open on Learning after the sheet closes (never pushed on a hidden stack).
  assert.match(app, /if \(onStudentsStack && learningModels && assessment\.kind === 'exam'\) return students\.openExamStudent/)
  assert.match(app, /opensInStack: \(assessment\) => onStudentsStack && /)
})

test('shell navigation asks before dropping editors, and Settings closes for records and destinations', () => {
  const app = read('./EdraApp.tsx')
  // Every academy choice goes through the guarded switch.
  assert.equal(app.match(/shell\.chooseAcademy\(/g)?.length, 2, 'only the guarded wrapper and the push tap call the shell directly')
  assert.match(app, /if \(unsavedEdits\.any\) \{\s*pendingPush\.current = null\s*sessionsPlatform\.present\(discardDialog\(/)
  assert.match(app, /const dropsEditor = \(popTeaching && teachingEditorOpen\(\)\) \|\| \(popStudents && students\.path\.some\(\(route\) => route\.kind === 'form'\)\)/)
  assert.match(app, /afterDiscarding\(\(\) => \{\s*\/\/ A destination always shows its page: Settings pushed over the current tab closes\.\s*shell\.closeSettings\(\)/)
  assert.match(app, /record\.kind === 'session' && teachingEditorOpen\(\)\)/)
  assert.match(app, /const openRecordHere = [^]*?shell\.closeSettings\(\)\s*openRecord\(/)
  assert.match(app, /onShowAgenda=\{keepTeachingEdits\(shell\.showAgenda\)\}/)
  // Editors register their unsaved state with the shell.
  assert.match(read('../design/useEditorGuard.ts'), /unsavedEdits\.register\(\(\) => latest\.current\.dirty\)/)
  assert.match(read('../features/learning/LessonEditor.tsx'), /unsavedEdits\.register\(\(\) => model\.dirty\)/)
})

test('workspace read-ahead stops with the academy selection or account it was read under', () => {
  const app = read('./EdraApp.tsx')
  assert.match(app, /useEffect\(\(\) => \(\) => workspacePrefetch\(shell\.assignments\)\.dispose\(\), \[context\?\.academyId, context\?\.epoch, profile\.userId\]\)/)
})

test('a record opened from the nested linked-records sheet waits for that sheet to close', () => {
  const details = read('../features/concerns/DetailsSheet.tsx')
  assert.match(details, /onOpenRecord=\{onOpenRecord \? \(record\) => \{ recordAfterRecords\.current = record; setPage\('main'\) \} : undefined\}/)
  assert.match(details, /const next = recordAfterRecords\.current\s*recordAfterRecords\.current = null\s*if \(next\) onOpenRecord\?\.\(next\)/)
})
