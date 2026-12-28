import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { translucent } from './views.ts'

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')

test('the quick bar fades into the page canvas in either appearance', () => {
  assert.equal(translucent('#FFFFFF', 0.85), 'rgba(255,255,255,0.85)')
  assert.equal(translucent('#000000', 0), 'rgba(0,0,0,0)')
  assert.equal(translucent('#0a1B2c', 1), 'rgba(10,27,44,1)')
  // Anything else (named or platform colors) passes through.
  assert.equal(translucent('red', 0.5), 'red')
})

test('the marking sheet is drawn with the design system, not the legacy system palette', () => {
  const sheet = read('./MarkingSheet.tsx')
  assert.doesNotMatch(sheet, /from '\.\/theme\.ts'/)
  assert.doesNotMatch(sheet, /BorderedButton|ProminentButton|TextButton/)
  assert.match(sheet, /from '\.\.\/\.\.\/design\/theme\.ts'/)
})

test('the marking sheet keeps a short title and names the full linked student underneath', () => {
  const sheet = read('./MarkingSheet.tsx')
  assert.match(sheet, /<platform\.NavigationBar title="Marking"/)
  assert.match(sheet, /<SheetIdentity title="Marking" name=\{model\.student\.fullName\}/)
  // Shared by assignments and exams: both open it from the one workspace view.
  assert.ok(read('./WorkspaceScreen.tsx').includes('assessmentTitle={model.title}'))
})

test('the rebuilt sheet keeps its save, conflict, retry and leave guards', () => {
  const sheet = read('./MarkingSheet.tsx')
  for (const call of ['model.useLatest()', 'model.reapply()', 'model.retryWork()', 'model.resumed()', 'model.discard()', 'replaceMessage(model.replacements)', 'leaveTitle(model.student.fullName)']) {
    assert.ok(sheet.includes(call), call)
  }
  assert.match(sheet, /if \(model\.isBusy\) return/)
  assert.match(sheet, /'Close without confirming'/)
  assert.match(sheet, /accessibilityLiveRegion="polite"/)
})

test('the assessment workspace, scan pane and corrections sheet use the design system and show assessment details above students', () => {
  for (const file of ['./WorkspaceScreen.tsx', './ScanPane.tsx', './CorrectionsSheet.tsx']) {
    const source = read(file)
    assert.doesNotMatch(source, /from '\.\/theme\.ts'/, `${file} should not import legacy ./theme.ts`)
    assert.match(source, /from '\.\.\/\.\.\/design\/theme\.ts'/, `${file} should import design/theme.ts`)
  }
  const workspace = read('./WorkspaceScreen.tsx')
  assert.match(workspace, /<AssessmentDetailsCard\b/)
  assert.ok(workspace.indexOf('<AssessmentDetailsCard') < workspace.indexOf('{listContent}'))
  assert.doesNotMatch(read('../../navigation/WorkspaceNavigation.tsx'), /systemGroupedBackground/)
})
