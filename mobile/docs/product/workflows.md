# Edra — native companion workflows

Approved by the owner, 2026-10-11. Confirmed MVP direction is separated from later workflow decisions; enhancement interactions remain provisional.

## Classroom work

The iPhone companion serves Owners, Head Admins, Admins and Instructors within their academy permissions. Staff select an academy, move between teaching and marking, and work on the same academic records used by the web application.

Staff can select a schedule, start or open a live session, record attendance, end the session and finalize attendance. Ending and finalizing remain separate actions. Unexpected and replacement attendance follow the shared attendance rules.

Students can be selected manually or identified through supported student-code scanning. Camera identification finds the student; it does not itself record attendance or marks. Manual selection remains available when scanning is unavailable.

## App shell and navigation — EDRA-124

The companion opens on Overview and has five icon-only tabs for Overview, Sessions, Assessments, Students and Concerns. Overview shows recap rows for the selected academy, the academy picker, and the account avatar. The avatar opens Settings with sign-out. Students and Concerns remain placeholders.

Tab changes preserve separate Sessions and Assessments histories within the academy. A voluntary academy change follows the unsaved-marks guard, resets academy histories and returns to Overview. Account changes or lost membership invalidate affected work and stale responses. Starting a session opens it in Sessions.

Use native glass on supported iOS versions and the platform fallback elsewhere. Scanning remains a contextual action where student codes are enabled. Keep keyboard and safe areas clear, including the last scroll row and floating attendance actions.

## Physical marking

Staff find assignments needing review, identify a student, enter physical answers or marks, save private work and announce complete results. Standalone assignments remain markable before online content is released.

Question Sheet and Answer Sheet use the same compact instructor answer-entry flow. Written Work uses manual marking. Native entry follows the shared assessment rules rather than defining a separate marking model.

### Assignment marking interaction — EDRA-79

Settled during shaping, 2026-10-18. The web assignment marking sheet is the interaction reference, adapted to native phone controls. Deliver question-by-question entry and fast part totals together. Navigation shell ownership stays with EDRA-124; this feature supplies its assignment destination. Assignment and exam creation, editing, scheduling, availability and lifecycle (close, reopen, archive) remain web workflows (owner decision, 2026-12-19). The only change to assessment content on mobile is managers' controlled answer-key correction and question exclusion, described below.

Show active and closed assignments, including overdue work; due dates never hide markable work. The React Native root filters by status (Active by default, Closed, All); Overview's recap always lists active work. Closed assignments permit marking and announcement of received work but no new physical work. Archived assignments and closed years are read-only. Standalone and attached assignments use the same marking flow. The assignment workspace offers student name/code search and All, Not received, Needs marking, Marked and Unannounced filters; distinguish complete private work, announced results and pending corrections.

Present a full-height native marking sheet titled with the student's name, a part selector with the overall score on the same row, By question / Fast mark controls, scrollable entry, feedback and a keyboard-safe Save action. Use five questions per page, as on web; allow rows and answer buttons to wrap for accessibility. Choice entry uses numbered questions and choice letters plus explicit Blank; Blank records an unanswered question, while Clear restores not entered. Written Work uses decimal question marks with maxima and a quick toolbar: Previous, Next, Zero, Full marks and Clear. Toolbar actions stay on the current question; navigation is explicit. Show progress and part totals. The companion does not offer the excused adjustment; an existing excused mark stays as saved and is shown read-only. Scores use exact decimals within the shared maxima.

Name search, typed code and camera identification select a student into that same sheet. Code lookup is server-authoritative and saves remain bound to the previewed permanent student record. Scanning opens the sheet directly with no separate identity confirmation and writes nothing by itself. Pause recognition during entry; suppress repeated recognition until the handled code leaves the camera view. Camera denial or disabled codes never removes manual selection.

After an acknowledged save, prepare selection for the next student; a camera run resumes scanning. Keep the selected part and entry mode within the current assignment run, but reset question position and student-specific inputs. Existing saved work stays visible and is never replaced by defaults. If the retained mode differs from the saved representation, show that representation and require an explicit replacement choice before saving over it. Changing modes alone never changes saved work. Preserve the shared replacement/history semantics rather than mixing fast totals and question-derived marks. Leaving a dirty sheet or changing students asks Save, Discard or Keep editing. A voluntary academy change uses the same guard; sign-out or lost membership clears the affected state immediately.

Keep failed or uncertain requests and their inputs in memory in the current account/academy/assignment context. Retry the identical mutation with its original key and payload; prevent duplicate submissions and edits to an unresolved request until its outcome is reconciled. Advance only after acknowledgment. There is no offline queue or promise of recovery after app termination. A conflict preserves attempted inputs, displays current server work and requires explicit review/reapplication against the latest version before a new save; never silently merge or overwrite. Refresh after returning to the app, reconciling pending requests before replacing local edits. Ignore late responses from obsolete account/academy contexts.

Announce remains outside the save flow, available for one student or explicitly selected students. A long press on a row (or its accessibility action) only starts selection, with that student selected when eligible; announcing always needs the explicit Announce action. Selection is limited to loaded, visible rows; no hidden selection across filters and no implicit select-all across pages. Every announcement, including one selected student, is reviewed first in a confirmation that lists names, counts and current totals, and identifies corrections. A busy, uncertain or failed announcement stays visible with Retry; success is shown only after the server acknowledges it. Only complete, saved and currently permitted results qualify; an ineligible selection explains the reason and cannot be announced. Submit the selected student versions atomically with a stable retry key. Any conflict refreshes the selection for review without partial announcement. Previously announced results stay official until changed private work is announced; unchanged announcement produces no duplicate result event.

Per-student marking also records the student's work status (received, received late, missing, excused or not received) under the shared rules: newly received work needs permission to record work (none once closed), and missing, excused or not received need the student's marks cleared. A status change is refused while marks are unsaved, uses the student's version and keeps an unanswered request for an identical Retry.

### Answer-key corrections and exclusions — owner decision, 2026-12-19

Owners, Head Admins and Admins open the Answer key from an assignment or exam workspace once work has begun (the server grants `actions.correct`). It lists every question by its original number with its current key; excluded questions are faded and offer nothing. A choice question offers its existing choices to move the key; any question offers Exclude. Each action confirms its impact first: the key change, the new effective maximum, re-marking of fast-marked assignment totals, private recalculation with announced results kept official until announced, and that exclusion can't be undone. Excluding an exam's last scored question is refused. Commands name the scoring revision reviewed; if it changes elsewhere, the selection stays, the latest basis is shown and a deliberate review is required before a new correction. An unanswered command keeps its body and key for an identical Retry. The manager may instead close without confirming, after a warning that the change may have applied; the answer key and results are then reread before any new correction. Structure, wording, choices, student answers and reinstatement are never edited, and nothing is announced automatically.

The backend must enforce the approved assessment audience, work-source, closure, completeness, scoring and history rules. An online draft blocks a separate physical submission; online takeover preserves earlier physical draft history without mixing it into online work. Review of received online work remains subject to the shared rules. Mobile must expose authoritative permitted actions and source/read-only explanations rather than inventing a second policy. Source inspection found answer reads/writes and announcement missing from the bearer API and other approved assignment rules still outstanding; these are explicit backend delivery/dependency work, not evidence of deployed support. Parent delivery and content/solution integrations remain separate and must not be claimed from an announcement receipt alone.

## Academic notes — owner decision, 2026-12-19

The companion's first notes release follows the [academic notes rules](../../../web/docs/product/domains/notes.md) and creates immutable notes; editing, corrections, withdrawal and deletion are not offered.

- A student note belongs to one annual student record and starts staff-only. Student and Parent sharing are independent choices; neither keeps it internal. Choosing a student or attaching an activity never shares a note, and changing the student turns both choices off while keeping attached records. A session note is a whole-class, staff-only observation with no sharing choice.
- Add note opens the composer as a full-screen sheet over the current screen: from a student profile, a student row's actions, the assignment marking sheet, an exam student's marking page, a student's lesson access page (with the activity attached) and a session's menu. The parent report preview never offers notes.
- Staff write the note, optionally attach up to ten sessions, assignments, exams or lessons, and open Preview, which shows the subject, text, audience and records. Save note keeps the note staff-only; Save and share sends the chosen audiences. Pickers keep the draft. Closing an unsaved note asks Keep editing or Discard, and an unconfirmed save offers Retry or Close without confirming.
- Student profiles and session screens list their notes with audience and attached records; tapping an available record opens it.

Content preparation, broader student management, notes, reports and team follow-up belong to the provisional enhancements direction. Their native interactions and permissions must be reviewed against the app built by then before implementation planning.

Android uses the shared React Native companion and achieves functional parity with the iPhone companion at the time of the port. Android follows its platform conventions while preserving equivalent academic capabilities and rules.

## Recommendation and open decisions

Keep this as the companion's product reference. Detailed implementation plans must preserve the settled assignment interactions above; other workflows still need their own interruption, academy-switching, camera and collaborative-edit decisions.

Do not imply offline finalization or automatic answer-sheet recognition. Review any such capability separately. Enhancement workflows remain provisional; the student portal has no new scope in this review.
