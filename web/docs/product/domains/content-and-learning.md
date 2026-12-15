# Edra — lessons and learning releases

Assessment terminology updated 2026-12-01: [exam consolidation](assessments.md#exam-consolidation--confirmed-2026-12-01) retires quizzes. Lessons attach assignments or exams; exams use the same attempt rules whether attached or standalone. Existing published history is preserved.

Approved by the owner, 2026-10-11. Detailed workflow decisions remain in the separate planning review notes.

## Lessons

A lesson organizes a portion of learning material. It brings together explanation videos, assignments, exams, homework and exam answer videos, and supporting resources such as PDFs.

Lessons belong to a program in an academy. Staff can prepare material before it is ready for students. Reuse across programs or academic years is an explicit copy operation, not automatic carry-over or shared editing of the same lesson.

Creation details confirmed by the owner, 2026-10-16: a lesson requires a title; its description is optional. Staff can save a lesson before adding any learning material. The existing track-removal and historical-preservation rules still apply.

Program scope clarified by the owner, 2026-10-18: the academic year, one grade (level) and optional track within that grade are specified in program scope. A lesson resides in that program and inherits all three; staff do not select them separately for each lesson. This defines the product context, not a requirement for a particular database table or storage design.

### Curriculum placement and planning

The academy supplies the subject. Each program owns one tree with sections and lessons interleaved in authored order at the root and under sections. Each lesson has exactly one placement. Create, move and reorder are atomic, reject cross-program or cross-academy placement and cycles, and detect conflicting edits.

Staff Content shows compact rows, including empty sections and unfinished drafts. Staff can create sections, create a draft at a location, place an existing lesson, and move rows with a pointer or keyboard. Section scope includes descendants. Search matches section or lesson names and shows the full path for matching lessons. Retain year, program and status filters, independent staff labels and existing lesson types. Coupon type controls access.

Section artwork, approved by the owner on 2026-12-15: a section may show one piece from Edra's approved vector artwork library, which replaces its folder mark in the staff tree. Whoever may rename the section (managers, or its creator) chooses it from a compact picker on the section's tile or its actions menu: subject, a color and square tiles, with None to remove it. Each artwork keeps its own color unless a preset or custom color is chosen; a reset returns to the artwork's own color. New and existing sections start without artwork. Changes are revision-checked like other curriculum edits. By default a lesson follows its direct parent section's artwork and color, or, when that section has none, the nearest ancestor section's; a lesson with no ancestor artwork, including one at the program root, has none. A lesson may instead have its own artwork and color, so siblings can differ; choosing Follow section clears it. The staff tree shows a lesson's artwork only when it has its own, never what it inherits, with the status dot after the title. Lesson artwork is chosen in the lesson editor: Add or Change artwork in the lesson's menus opens the editor with the picker showing. The lesson's card shows the artwork it uses, its own or the one it follows: across the top of the lesson sheet's Overview card, fading into the title and text (where the program and material counts become small icons at the end of the description), and as a full-height tile on the left of the editor's card. Editors hover the artwork to change it, or use an Add artwork button revealed with a card that has none; lesson editing rights apply (managers any lesson, instructors their own), in an open year and not while archived. A lesson's artwork is outside the lesson document: it is not versioned and needs no review. Moving a lesson or changing a section's artwork changes what lessons without their own inherit. Showing section and lesson artwork in the student portal is deferred.

A draft may have a private planned publication date. Only the manager's Schedule publication command creates a schedule. The editor shows the combined known video runtime and flags totals over four hours. Three to four hours of explanation and worked applications is an authoring target. Staff choose the number of applications and can publish longer lessons. Split lessons when parts need independent publication, access, expiry or attendance grants.

During cutover, move each legacy Field classification into a corresponding top-level section within its program. Keep uncategorized lessons at the root and preserve historical evidence.

## Learning releases

A release is the explicit publication of a lesson within its program's academic year and grade/track scope. A level-wide program serves eligible students across that level's tracks and groups. Creating a lesson inside the program establishes its draft context directly; staff do not perform a separate yearly-release setup action.

The release holds that year’s student progress, learning-access relationships and assessment activity. Reusing material in another year does not reset or rewrite the earlier students’ work.

Staff prepare a release as a draft, then release it when it is ready. Students cannot see draft releases. A release requires at least one ready explanation video before it becomes student-visible.

## Preparing and organizing material

Owners, Head Admins, Admins and Instructors can create lessons, prepare draft releases, add videos and resources, and prepare attached assessments and answer material.

Owners, Head Admins and Admins release content, manage its published audience and archive lessons or releases. Instructors prepare learning material but do not release it to students.

Ownership and review updated by the owner, 2026-10-21: instructors may edit their own lessons, including lessons that have already been published. Their edits remain in the working draft until a manager explicitly publishes them; the existing published snapshot stays visible to students. Instructors may continue editing while review is pending and submit their changes for manager review. Managers may edit academy lessons, leave feedback, request changes and publish. Instructors cannot edit another instructor's lessons or publish changes. These content-lesson permissions do not change assessment preparation, marking or announcement permissions. This replaces the earlier restriction to never-published instructor drafts; implementation must enforce the updated rule on the server and in the database.

Materials can be arranged in a teaching order within the lesson. Adding an assignment or exam makes it part of the lesson’s learning experience; assessment rules still govern submissions, marking and results.

Confirmed by the owner, 2026-10-16: the lesson editor supports adding explanation videos, attaching assessments and their answer videos, and attaching documents and supporting resources. Staff can both select an existing assessment and create a new assessment from the lesson editor. Both paths follow the same assessment ownership, audience, attachment and history rules.

## Assessments within content

Assignments may be created independently and attached to new or existing content later. Attaching them preserves work and marks already recorded. Once an already attached assessment has work in progress or recorded work, its attachment cannot be removed or moved to another lesson. First attachment of a standalone assignment with existing work remains allowed.

Assignments and exams can be attached to lessons, with at most one content-lesson attachment per assessment in its academy and academic year. Assessments may remain unattached. Exams can also be fully standalone and available to students through their own assessment flow. An exam following a revision lesson is an example of optional attachment.

Students reach attached online assessments through the released lesson, subject to their assessment availability rules. Assignment visibility does not require a separate assignment-release action. Results are announced separately and become part of the student’s performance.

An attached assessment and its annual content release must share academy and academic year. The release's audience must cover the entire configured assessment audience; attachment cannot broaden assessment eligibility. Standalone exams remain available through their own assessment flow.

Answer material belongs to the assessment it explains. A release’s explanation access does not by itself unlock homework or exam answer videos. Exam answer material follows exam solution qualification and requires an unrevoked lesson grant; expiry alone does not remove it.

## Student experience

My lessons shows current and expired unrevoked access from attendance, coupons and staff grants. Show all adds eligible releases and upcoming first publications. Trusted reads apply caller, academy, open year, grade-wide or matching-track audience and suspension rules before search, counts, pagination and ancestor projection. Return only branches leading to visible matches. Failure in one academy leaves other academies available.

Use curriculum order for the tree and Next lesson. Initially expand the most recently active resumable lesson's path. In Show all also expand the next eligible upcoming lesson, otherwise the newest eligible publication within seven days. Remember manual expansion and back-navigation location within scope. Keep Continue learning on Home.

Upcoming shows only title, path and scheduled Cairo date/time for a live pending first publication due within the next seven days. Reuse the worker's current saved candidate, scheduler authority and readiness checks in a read-only evaluation. Re-evaluate eligibility when those inputs change. Overdue, cancelled, stopped, archived and unready candidates are hidden. Updates retain the current public release. First publication changes the row in place. Upcoming provides no material, coupon or progress operations.

Within a lesson, students watch available explanation videos, open resources, complete assignments and exams, and view answer material when eligible. They can follow their progress and resume video playback where they left off.

Lesson progress and announced assessment performance describe different parts of the student’s learning. Watching a lesson does not create an assessment result.

Student progress confirmed by the owner, 2026-10-25: an explanation video completes after the student watches at least 90% of its unique timeline. Seeking does not count, and replaying a section does not count twice. Save the latest playback position separately for resume. Documents are excluded from completion. Each attached assessment completes through its official submission; answer materials are optional and excluded. Lesson completion is the number of completed explanation videos and submitted attached assessments out of those currently published. Progress never grants access, extends access or satisfies a prerequisite.

Keep activity per student annual record, lesson and video asset. Reusing material in a different lesson or academic year starts separate progress. Adding or replacing published videos recalculates current completion while preserving earlier viewing history. Renaming or reordering the same video does not reset activity; removed material stays in history and leaves the current denominator. The most recently opened playback session controls resume position; older sessions may contribute watched coverage but cannot overwrite that newer position. Save periodically and on pause/close; abrupt browser or network loss may leave the last few seconds unsaved. Progress reflects player-reported activity, not verified mastery.

Access duration, answer unlocks, playback restrictions and assessment attempt limits are defined in their own rules.

### Staff viewing history

The staff [Progress tab and Online activity card](../../ui/student-details.md#lesson-progress-and-online-activity) show watching the explanation separately from completing attached assessments. A lesson's explanations are watched once every published explanation video has saved at least 90% unique viewing coverage. A video without measurable coverage has unavailable viewing status. Only accepted saved viewing establishes a finish date. Keep the first recorded finish for the explanation material the student watched. Renaming or reordering the same videos preserves that finish. Replacing or adding explanation material can create new work while the earlier viewing remains in history. Existing records can have known watched status and an unknown finish date.

## Teaching in sessions

Staff record which released material was taught in a session. A session may cover several lessons, and a lesson may be taught across several sessions or to different groups at different times.

The association records the material actually covered. Finalized attendance and replacement attendance use that information to determine the corresponding explanation access and resolved missed material.

Initial session-linking implementation scope, 2026-10-19, under the owner's delegated implementation direction: all active staff, including instructors, may record taught lessons in a live or ended session while its year is open, the session is not archived and attendance has never been finalized. Select published lessons in the same academy/year whose grade and optional track cover the session's captured audience. Links are optional; attendance can be finalized without any. The first finalization locks the links for this slice, including an empty list. Post-finalization content corrections remain separate work and do not establish the unresolved access-revocation policy.

Each saved association preserves the selected published content revision and title. Subsequent lesson edits, republication, archival and track removal do not rewrite what was recorded as taught. Changes before finalization retain their own versioned history and invalidate an older attendance review. Recording taught lessons alone does not grant student access; the access consumer remains a separate integration.

## Changes and history

Staff may revise draft material. Once students have activity on a release, changes preserve their submissions, results, progress and the material needed to explain that history.

Confirmed by the owner, 2026-10-16, and extended to instructor-owned lessons on 2026-10-21: edits to a published lesson remain unpublished until a manager explicitly publishes the changes. Saving edits alone does not change what students see. The currently published material remains the student-visible version while edits are being prepared. Publishing changes still obeys assessment locks and academic-history preservation. Editing or replacing material does not reset student access periods.

Confirmed 2026-10-25: managers can publish their current editor changes directly without first pressing Save draft. Save and publication execute atomically with the current version check and all readiness/history validation. Failed publication changes neither the stored draft nor the live snapshot, and the editor retains unsaved changes for correction. The separate Save draft action remains available; instructors still require manager publication.

Confirmed by the owner, 2026-10-31, and updated 2026-11-03: the author of a working draft can keep it as its own version from version history with Save version. Once the lesson is published, the same place also offers publishing or submitting the edits. Saves after that form a new draft entry. A kept version changes nothing for students until a schedule publishes it.

### Scheduled publication and saved versions

Confirmed by the owner, 2026-10-31, and updated 2026-11-03.

Owners, Head Admins and Admins may schedule both a lesson's first publication and an update to an already-published lesson. They may inspect, reschedule or cancel the scheduled publication. Times are entered and shown in Africa/Cairo wall time and stored as one unambiguous instant; the server requires a future time. A wall time skipped when daylight saving starts is rejected, and a repeated autumn hour means its earlier occurrence, as elsewhere in Edra.

Updated by the owner, 2026-11-03: there is no separate confirmation or approval step. Save version is an ordinary history checkpoint, available to anyone who can edit the lesson, including Instructors, and it need not be publishable when saved. Scheduling when no version has been saved since the last publication saves the current draft as that version; an unchanged draft has nothing to schedule. Managers schedule from the editor's Schedule button, which opens the schedule dialog directly, and from a lesson row's menu before its first publication. Ordinary saves and autosaves are not saved versions.

When the schedule executes, it atomically publishes the latest version saved since the last publication, including one saved after scheduling, whoever saved it. The manager who last scheduled or rescheduled it is accountable. It never publishes unsaved working changes or a version frozen when the schedule was created, and it leaves the working draft in place. For example: one person saves a first version with two videos and an assignment; another adds two answer documents and saves; a manager schedules publication a week later; the second person removes one document added by mistake and saves again. Publication then contains two videos and the assignment with one document, and history shows three saved versions. Saving another version updates what will publish without changing the scheduled time. For an already-published lesson, its current published version remains student-visible until the scheduled update succeeds. Earlier saved versions and publications remain in history. Publication does not reset existing student access periods.

Execution rechecks the live authority of the manager who last scheduled or rescheduled the publication, plus lesson, academic-year and material readiness, audience and attachment compatibility, assessment locks and academic-history rules. Rescheduling transfers that responsibility to the rescheduling manager. Transient errors retry automatically within a bound. Lost authority or failed validation stops the schedule with a recorded, actionable reason for manual correction. Failed execution does not replace the current publication. Execution runs without a browser. Scheduling changes and execution outcomes are recorded, and retries do not create duplicate publications.

A successful Publish now atomically cancels the pending schedule; a failed Publish now leaves the schedule and live snapshot unchanged. A cancellation acknowledged before execution prevents it; if execution won, the actual outcome is reported instead of a false cancellation. Archiving a lesson stops its schedule, so restoring it needs a manager to act again.

Confirmed by the owner, 2026-10-31: rescheduling transfers execution responsibility to the manager who most recently scheduled or rescheduled the publication. The worker checks that manager's live authority. A successful Publish now cancels the pending schedule atomically with immediate publication; failed publication leaves the schedule unchanged.

### Archival

Archiving a lesson removes its published release from active student learning while retaining its records. Managers can archive and restore lessons. Restoration returns a lesson to a draft, not directly to student visibility; a manager must explicitly publish it again under the usual readiness and history rules. This does not authorize deleting stored video assets, resetting access periods or rewriting earlier academic history. Closed-year records remain read-only under the academic-year rules.

When a track is removed, affected lessons and their current released audiences become level-wide under the approved track-removal rules. Earlier activity and snapshots retain their historical identity.

## Academic-year reuse

Confirmed by the owner, 2026-10-16: a program starts with no lessons in a new academic year. Opening the year does not automatically carry over old lessons or create drafts from them. New content and new lessons are prepared for that year; earlier academic history is preserved.

An academy can explicitly reuse earlier material for a new year by copying it into the destination program and preparing its release. New-year student progress and access are established for that release; the previous year’s activity remains separate.

Optional cross-program reuse confirmed by the owner, 2026-10-16: instructors and managers can explicitly choose to reuse a whole lesson or individual learning material from another program within the same academy, including during the term. Reuse creates an independent copy, not a linked instance: edits to either copy do not change the other. Instructors may reuse published material only, not other instructors' unfinished drafts. Reuse is an available action, not the default or an automatic carry-over, and does not grant instructors permission to publish content. Manager source-draft reuse permissions remain to be agreed; existing assessment attachment, audience and historical-record rules remain in force. Logical independence does not require duplicating stored video/document binaries; asset storage is an engineering detail that must preserve that independence.

Whole-lesson copying confirmed by the owner, 2026-10-16: copy all of the lesson's learning material as a starting point, including explanation videos, documents, attached assessments and their answer videos. Copied assessments are fresh assessment definitions with their questions and settings, not another attachment to the source assessment; student answers, marks, results, progress and access are not copied. Clear copied assessment dates, including deadlines and opening/closing dates, so staff set new ones. Copied assessments target the whole destination program by default, using its grade and optional track; source group selections are not carried over. An instructor can edit their copied draft before submitting it for manager review, and managers can edit it before publication. The normal draft/review/publication and assessment compatibility rules apply. Copying does not authorize retaining an incompatible source audience or academic year.

Closing a year ends its learning access and preserves its academic history. Student and parent visibility of historical results is governed by the reporting rules.

Copying or reusing a lesson creates independent exams (fresh identities, no availability dates, the destination program audience) and keeps answer material linked to its copied exam; student work, results, access and progress are never copied. A lesson completes an exam item only with the accepted official exam submission; drafts, started attempts and page views do not count.
