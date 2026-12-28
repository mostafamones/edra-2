// Run: node --test src/design/skeletons.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SKELETON_DELAY, SKELETON_FADE, SKELETON_PULSE } from './motion.ts'

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), 'utf8')

test('skeleton timing and pulse constants stay bounded and consistent', () => {
  assert.ok(SKELETON_DELAY > 0)
  assert.ok(SKELETON_FADE > 0)
  assert.ok(SKELETON_PULSE.duration > 0)
  assert.ok(SKELETON_PULSE.min >= 0 && SKELETON_PULSE.min < SKELETON_PULSE.max)
  assert.ok(SKELETON_PULSE.max <= 1)
  assert.ok(SKELETON_PULSE.initial >= SKELETON_PULSE.min && SKELETON_PULSE.initial <= SKELETON_PULSE.max)
  assert.ok(SKELETON_PULSE.reduced >= SKELETON_PULSE.min && SKELETON_PULSE.reduced <= SKELETON_PULSE.max)
})

test('representative staff screens use content-shaped accessible skeletons instead of generic rows', () => {
  const screens = [
    ['../features/teaching/TeachingScreen.tsx', 'Loading schedules'],
    ['../features/home/notifications.tsx', 'Loading notifications'],
    ['../features/home/ConversationScreen.tsx', 'Loading messages'],
    ['../features/account/PhoneScreen.tsx', 'Loading phone number'],
    ['../features/teaching/GroupEditor.tsx', 'Loading group'],
    ['../features/students/LearningAccess.tsx', 'Loading lessons'],
    ['../features/students/LearningAccess.tsx', 'Loading access'],
    ['../features/notes/NoteHistory.tsx', 'Loading notes'],
    ['../features/records/RecordPicker.tsx', 'Loading records'],
    ['../features/coupons/CouponsScreen.tsx', 'Loading coupon types'],
    ['../features/coupons/CouponsScreen.tsx', 'Loading batches'],
    ['../features/announcements/AnnouncementsScreen.tsx', 'Loading announcements'],
    ['../features/announcements/AnnouncementsScreen.tsx', 'Loading announcement'],
    ['../features/announcements/AnnouncementsScreen.tsx', 'Loading reactions'],
    ['../features/announcements/AnnouncementsScreen.tsx', 'Loading audience'],
    ['../features/learning/LearningScreen.tsx', 'Loading lessons'],
    ['../features/learning/LessonScreen.tsx', 'Loading lesson'],
    ['../features/learning/LessonScreen.tsx', 'Loading schedule'],
    ['../features/learning/LessonEditor.tsx', 'Loading lesson'],
    ['../features/learning/LessonEditor.tsx', 'Loading assessments'],
    ['../features/learning/LessonPages.tsx', 'Loading history'],
    ['../features/learning/LessonPages.tsx', 'Loading students'],
    ['../features/students/StudentProfile.tsx', 'Loading student'],
    ['../features/students/StudentProfile.tsx', 'Loading activity'],
    ['../features/students/StudentProfile.tsx', 'Loading report'],
    ['../features/students/StudentsScreen.tsx', 'Loading students'],
    ['../features/students/Assessments.tsx', 'Loading assessments'],
    ['../features/students/StudentForm.tsx', 'Loading'],
    ['../features/teaching/HistoryView.tsx', 'Loading history'],
    ['../features/teaching/GroupsView.tsx', 'Loading groups'],
    ['../features/teaching/SchedulesView.tsx', 'Loading schedules'],
    ['../features/teaching/GroupScreen.tsx', 'Loading group'],
    ['../features/teaching/GroupScreen.tsx', 'Loading students'],
    ['../features/teaching/ScheduleScreen.tsx', 'Loading schedule'],
    ['../features/concerns/ConcernsScreen.tsx', 'Loading conversations'],
    ['../features/concerns/ConcernsScreen.tsx', 'Searching'],
    ['../features/concerns/DetailsSheet.tsx', 'Loading'],
    ['../features/concerns/DetailsSheet.tsx', 'Loading records'],
    ['../features/concerns/DetailsSheet.tsx', 'Searching'],
    ['../features/concerns/DetailsSheet.tsx', 'Loading history'],
    ['../features/concerns/DetailsSheet.tsx', 'Loading staff'],
    ['../features/concerns/Composer.tsx', 'Loading records'],
    ['../features/concerns/StartDirect.tsx', 'Loading staff'],
    ['../features/concerns/CreateConcern.tsx', 'Loading staff'],
    ['../features/notes/NoteComposer.tsx', 'Loading students'],
    ['../features/sessions/screens/StartSessionScreen.tsx', 'Loading schedules…'],
    ['../features/sessions/screens/StartSessionScreen.tsx', 'Loading more schedules'],
    ['../features/assignments/AssessmentsList.tsx', 'Loading assessments'],
    ['../features/coupons/CouponBatchScreen.tsx', 'Loading coupons'],
    ['../features/home/HomeScreen.tsx', 'Loading academy overview'],
    ['../features/home/HomeScreen.tsx', 'Loading chats'],
    ['../navigation/UniversalSearchOverlay.tsx', 'Searching'],
  ] as const
  for (const [file, label] of screens) {
    const source = read(file)
    assert.doesNotMatch(source, /\bSkeletonRows\b/, `${file} should not use generic SkeletonRows`)
    assert.doesNotMatch(source, /<Pending\b/, `${file} should not use generic Pending`)
    assert.ok(
      source.includes(`accessibilityLabel="${label}"`) || source.includes(`accessibilityLabel={label}`) || source.includes(`label="${label}"`),
      `${file} should keep accessible label "${label}"`,
    )
  }
})
