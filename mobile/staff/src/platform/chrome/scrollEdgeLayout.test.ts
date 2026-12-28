// Run: node --test src/platform/chrome/scrollEdgeLayout.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { overlayBottomEdge, PAGE_BOTTOM_EDGE, pageBottomEdge, SHEET_BOTTOM_EDGE_BASE, SHEET_TOP_EDGE, sheetBottomEdge } from './scrollEdgeLayout.ts'

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), 'utf8')

test('sheet and overlay edge heights are positive and clamp negative inputs', () => {
  assert.ok(SHEET_TOP_EDGE > 0)
  assert.ok(SHEET_BOTTOM_EDGE_BASE > 0)
  assert.equal(sheetBottomEdge(34), 34)
  assert.equal(sheetBottomEdge(34, 76), 110)
  assert.equal(sheetBottomEdge(-8, -4), 0)
  assert.equal(overlayBottomEdge(30, 48), 90)
  assert.equal(overlayBottomEdge(12, 48, 20), 80)
  assert.equal(overlayBottomEdge(-5, 48, -10), 48)
})

test('page bottom edges clamp negative inputs', () => {
  assert.ok(PAGE_BOTTOM_EDGE > 0)
  assert.equal(pageBottomEdge(34), 34 + PAGE_BOTTOM_EDGE)
  assert.equal(pageBottomEdge(34, 120), 154)
  assert.equal(pageBottomEdge(-8, -4), 0)
})

test('student, group and session detail pages put the top edge under their transparent bar while their sheets keep sheet edges', () => {
  const student = read('../../features/students/StudentProfile.tsx')
  assert.match(student, /<StatusBarBlur extra=\{-OVERLAY_BAR_EDGE_TRIM\} \/>/)
  assert.equal((student.match(/<ScrollEdge edge="top" height=\{SHEET_TOP_EDGE\}/g) ?? []).length, 3)

  const session = read('../../features/sessions/screens/SessionScreen.tsx')
  assert.match(session, /<StatusBarBlur extra=\{-OVERLAY_BAR_EDGE_TRIM\} \/>/)
  assert.doesNotMatch(session, /<ScrollEdge edge="top"/)
  assert.match(session, /<ScrollEdge edge="bottom" height=\{pageBottomEdge\(bottom\)\}/)
  assert.doesNotMatch(session, /SHEET_TOP_EDGE|sheetBottomEdge/)

  const group = read('../../features/teaching/GroupScreen.tsx')
  assert.match(group, /<StatusBarBlur extra=\{-OVERLAY_BAR_EDGE_TRIM\} \/>/)
  assert.match(group, /<BottomBarBlur height=\{selecting \? pageBottomEdge\(insets\.bottom, 120\) : pageBottomEdge\(insets\.bottom\)\}/)
  assert.doesNotMatch(group, /<BottomBarBlur height=\{insets\.bottom \+/)
})

test('Android scroll-edge fallback preserves native behavior by rendering nothing', () => {
  const android = read('./StatusBarBlur.tsx')
  assert.match(android, /export function StatusBarBlur[\s\S]*?return null/)
  assert.match(android, /export function BottomBarBlur[\s\S]*?return null/)
  assert.match(android, /export function ScrollEdge[\s\S]*?return null/)
})

test('iOS soft scroll-edge views remain non-interactive overlays', () => {
  const ios = read('./StatusBarBlur.ios.tsx')
  assert.match(ios, /<NativeStatusBlur pointerEvents="none"/)
  assert.match(ios, /<AnimatedStatusBlur pointerEvents="none"/)
  assert.match(ios, /<SoftFade[\s\S]*?pointerEvents="none"/)
})

test('representative scrollable sheets and overlays wire the shared scroll-edge primitives', () => {
  const targets = [
    ['../../navigation/UniversalSearchOverlay.tsx', /<BottomBarBlur\b/],
    ['../../features/home/notifications.tsx', /<ScrollEdge edge="top"/],
    ['../../features/home/notifications.tsx', /<ScrollEdge edge="bottom"/],
    ['../../features/records/RecordPicker.tsx', /<ScrollEdge edge="top"/],
    ['../../features/teaching/GroupEditor.tsx', /<ScrollEdge edge="top"/],
    ['../../features/teaching/ScheduleEditor.tsx', /<ScrollEdge edge="top"/],
    ['../../features/students/LearningAccess.tsx', /<ScrollEdge edge="top"/],
    ['../../features/students/StudentProfile.tsx', /<ScrollEdge edge="top"/],
    ['../../features/students/Assessments.tsx', /<ScrollEdge edge="top"/],
    ['../../features/students/ProfileInsights.tsx', /<ScrollEdge edge="top"/],
    ['../../features/students/StudentForm.tsx', /<ScrollEdge edge="top"/],
    ['../../features/learning/LessonScreen.tsx', /<ScrollEdge edge="top"/],
    ['../../features/learning/LessonEditor.tsx', /<ScrollEdge edge="top"/],
    ['../../features/learning/LessonPages.tsx', /<ScrollEdge edge="top"/],
    ['../../features/learning/CorrectionsSheet.tsx', /<ScrollEdge edge="top"/],
    ['../../features/teaching/ScheduleScreen.tsx', /<ScrollEdge edge="top"/],
    ['../../features/concerns/DetailsSheet.tsx', /<ScrollEdge edge="top"/],
    ['../../features/concerns/StartDirect.tsx', /<ScrollEdge edge="top"/],
    ['../../features/concerns/StartDirect.tsx', /<ScrollEdge edge="bottom"/],
    ['../../features/concerns/CreateConcern.tsx', /<ScrollEdge edge="top"/],
    ['../../features/concerns/CreateConcern.tsx', /<ScrollEdge edge="bottom"/],
    ['../../features/notes/NoteComposer.tsx', /<ScrollEdge edge="top"/],
    ['../../features/sessions/screens/StartSessionScreen.tsx', /<ScrollEdge edge="top"/],
    ['../../features/sessions/screens/AddAttendeeScreen.tsx', /<ScrollEdge edge="top"/],
    ['../../features/sessions/screens/FinalizeReviewSheet.tsx', /<ScrollEdge edge="top"/],
    ['../../features/sessions/screens/LateDeadlineSheet.tsx', /<ScrollEdge edge="top"/],
    ['../../features/sessions/screens/SessionScreen.tsx', /<ScrollEdge edge="bottom"/],
    ['../../features/sessions/screens/SessionsHomeScreen.tsx', /<ScrollEdge edge="top"/],
    ['../../features/account/EditProfileScreen.tsx', /<ScrollEdge edge="top"/],
    ['../../features/account/NotificationsScreen.tsx', /<ScrollEdge edge="top"/],
    ['../../features/account/PhoneScreen.tsx', /<ScrollEdge edge="top"/],
    ['../../features/coupons/CouponBatchScreen.tsx', /<ScrollEdge edge="top"/],
    ['../../features/coupons/sheets.tsx', /<ScrollEdge edge="top" height=\{SHEET_TOP_EDGE\}/],
    ['../../features/assignments/WorkspaceScreen.tsx', /<ScrollEdge edge="top" height=\{SHEET_TOP_EDGE\}/],
    ['../../features/assignments/CorrectionsSheet.tsx', /<ScrollEdge edge="top" height=\{SHEET_TOP_EDGE\}/],
    ['../../features/assignments/MarkingSheet.tsx', /<ScrollEdge edge="top" height=\{SHEET_TOP_EDGE\}/],
    ['../../features/assignments/MarkingSheet.tsx', /<ScrollEdge edge="bottom" height=\{sheetBottomEdge\(/],
    ['../../features/concerns/ConversationView.tsx', /<ScrollEdge edge="top" height=\{SHEET_TOP_EDGE\}/],
    ['../../features/teaching/GroupScreen.tsx', /<ScrollEdge edge="top" height=\{SHEET_TOP_EDGE\}/],
    ['../../features/teaching/GroupScreen.tsx', /<ScrollEdge edge="bottom" height=\{SHEET_BOTTOM_EDGE_BASE\}/],
    ['../../navigation/ShellNav.tsx', /<ScrollEdge edge="top" height=\{SHEET_TOP_EDGE\}/],
  ] as const
  for (const [file, pattern] of targets) {
    assert.match(read(file), pattern, `${file} should match ${pattern}`)
  }
  assert.doesNotMatch(read('../../features/assignments/MarkingSheet.tsx'), /<ScrollEdge[^>]*height=\{\d+\}/)
  assert.doesNotMatch(read('../../features/teaching/GroupScreen.tsx'), /EdgeFade/)
  assert.equal((read('../../features/assignments/CorrectionsSheet.tsx').match(/<ScrollEdge edge="top" height=\{SHEET_TOP_EDGE\}/g) ?? []).length, 2)
  assert.equal((read('../../features/coupons/sheets.tsx').match(/<ScrollEdge edge="top" height=\{SHEET_TOP_EDGE\}/g) ?? []).length, 3)
})
