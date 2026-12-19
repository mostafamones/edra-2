# Edra — academic notes

## Approved subjects and audiences

Owner decisions for the first academic notes release, 2026-12-18. These replace the subject and visibility options in the October draft.

- **Student note.** Each note belongs to exactly one student's [annual record](student-records.md) and appears in that student's history for the relevant academy and year. An observation about one student's participation in a session, submission or result is a student note. The activity provides context.
- **Session note.** A whole-class observation belongs to one session and stays staff-only. It appears in session history and never enters individual student histories. There is no option to share it with students or parents.

Student notes start staff-only. Staff can independently choose **Student** and **Parent**. Selecting neither keeps the note internal. Selecting both shares the same note with both audiences. Choosing a student or linking an activity does not share the note.

## Release boundaries

The first [parent report](parent-reports.md) and [WhatsApp](messages.md) release has no dependency on academic notes under the 2026-12-04 scope decision.

[Announcements](announcements.md) remain academy communications even when sent to one student. They never enter academic performance history. The student portal's Notifications page has a **Notes** filter for announcements and, later, explicitly shared academic notes.

## Web composer and history

The composer opens over the current page. Staff start a note with **New note** in the student record's or student row's actions menu, or with **Add note** in an assignment's or exam's actions menu, the marking sheet, or the note button on an attendance, assessment student, lesson student or student lesson-progress row. Row buttons appear when the row is hovered or focused, and always on touch screens. **Add note** in a session's actions menu starts a whole-class note. The page supplies the student and related activity where available. Starting on an assessment or lesson without a selected student opens the student picker. Changing the student resets sharing.

Staff enter text, optionally attach sessions, lessons, assignments or exams, and choose **Save note** or **Save and share**. The first implementation accepts up to 5,000 characters and ten distinct record links. **Preview** shows the text and attached titles and types. When closing an unsaved note staff can keep editing or discard it.

Student observations appear in the annual student history and on linked activities. Session history distinguishes whole-class observations from notes about individual students. Staff links respect the reader's access. Students see explicitly shared notes under Notifications and parents see theirs in the private report, including the staff preview. Both receive the attached title and type saved with the note. Sharing grants no access to the underlying record and changes no official mark, feedback, attendance or report metric.

Staff can delete their own saved notes on the web. Deletion hides the note from all linked histories, the student portal and parent reports while retaining the original observation for history. It sends no WhatsApp messages. Native staff clients use the [academic notes API](../../api/notes.openapi.yaml) for the same history, composer search and creation. The correction, withdrawal and messaging proposals below remain undecided.

## Working draft

The following delivery and lifecycle proposals remain open unless separately approved in the [staff permission matrix](../permissions.md).

### Sharing and corrections

Staff may prepare outward-facing notes privately before sharing them. Sharing a parent-visible note makes its approved text available in the report and creates the applicable parent message. Student-visible notes appear in the relevant student context when shared.

An edit to a previously shared note remains private until the correction is shared. The previous shared version remains visible in the meantime. Sharing a changed note preserves the earlier version and records the correction; sharing unchanged text does not send another message.

Retraction removes a note from its outward-facing view while retaining its history. It cannot erase messages already delivered. A shared note with external effects is not hard-deleted.

### Staff permissions

Owners, Head Admins, Admins and Instructors may create notes with the supported visibility options. Instructors may edit and share corrections to their own notes, and delete their own unused drafts. Managers may manage other staff members' notes and unused drafts.

No role may use note visibility to expose another student's private information.

## Open decisions

- Can staff share or retract a correction for one audience while leaving the other audience's version unchanged? Who can retract a shared note?
- Does parent sharing include WhatsApp as well as the report? If so, decide whether to send a withdrawal message after delivery, its wording and retry policy.
