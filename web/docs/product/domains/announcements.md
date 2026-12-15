# Edra — announcements

Approved by the owner for the web announcements release, 2026-12-15. This is the canonical product reference for announcements. Implementation notes live in the [announcements module](../../../src/modules/announcements/README.md); the bearer contract is in the [announcements OpenAPI](../../api/announcements.openapi.yaml).

## Purpose

An announcement is an academy communication authored by an authorized staff member: a room change, a schedule change, a reminder, an internal staff notice. It has a title, a body, a selected audience, optional student and parent delivery, optional attached records and a publication time. Recipients read it and react with an emoji. There are no replies, comments, conversations or voice notes.

Announcements are separate from:

- **Academic notes.** An announcement sent to one student remains an announcement; it never enters academic performance history. The [notes](notes.md) draft remains a draft and is not implemented by this release.
- **Concern threads** and private staff conversations.
- **Assessment result announcement** (publishing official results) and **automated parent WhatsApp updates**. Neither changes meaning, and announcements create no WhatsApp message.

## Lifecycle

| State | Meaning |
|---|---|
| Draft | Saved, unpublished, private to its author and management. |
| Scheduled | Will publish at a future time; the recipient count is a preview until then. |
| Not published (failed) | A scheduled announcement that could not publish because authority, scope, audience or year changed. It shows the reason and can be corrected and rescheduled or returned to draft. |
| Published | Delivered; recipients were frozen when it published. |
| Withdrawn | Removed from recipients at once; deleted with its history 5 minutes after withdrawal. |

There is no approval workflow. Drafts can be edited and deleted; scheduled announcements can be changed or cancelled (returned to draft) until they publish. Published announcements are never deleted.

Publication resolves the final audience from current data and freezes one recipient entry per student record, parent report or staff membership in the same transaction. Students who later join a group do not receive older announcements; moving a student does not rewrite history. Frozen history never overrides current access: every read rechecks the student's current record, the report link or the staff membership.

Scheduled announcements publish from the existing minute-level Worker cron. When due, Edra rechecks the author's and scheduling staff member's active membership and publishing authority, instructor scope, the audience and the year, resolves recipients from current data and publishes once and atomically. Overlapping runs and retries never duplicate it. When it cannot publish, nothing is sent and the reason is recorded. Times are entered and shown in the academy time zone (Africa/Cairo) and stored as instants.

### Corrections and withdrawal

Published announcements can be corrected by their author or management: title and body only. Recipients see an **Edited** marker; the previous text is kept in internal history with who corrected it and when. The audience stays fixed and nobody is notified again. Changing the audience needs a new announcement.

Withdrawal, after explicit confirmation, removes the announcement from recipient lists and detail views; old links show a withdrawn state and reactions stop. Owner decision: 5 minutes after withdrawal Edra deletes the announcement with its audience, attached record, recipients, reactions and correction history; until then authorized staff still see it in Sent.

## Staff permissions

| Action | Owner | Head Admin | Admin | Instructor |
|---|---|---|---|---|
| Create, publish now, schedule | Yes | Yes | Yes | Within assigned scope, no approval |
| Entire academy; staff announcements | Yes | Yes | Yes | No |
| Grades, groups, sessions, classes, assessments, individual students; students, parents or both | Yes | Yes | Yes | Within assigned scope |
| Edit, correct, cancel, withdraw, delete drafts | Any author | Any author | Any author | Own only |
| Recipient, read and reaction details | Academy announcements | Academy announcements | Academy announcements | Own announcements |
| Assign instructor publishing scope | Yes | Yes | Yes | No |
| Receive staff announcements | Yes | Yes | Yes | Yes |

All roles need an active (unsuspended) academy membership. Instructors cannot browse other staff members' student announcements.

### Instructor publishing scope

Browsing groups and students does not grant announcement authority. Management assigns each instructor one or more grades or groups for the open academic year from Team (member menu → **Announcement audience**). A grade assignment covers the grade's groups and eligible students; a group assignment covers the students currently placed in it. An instructor with no assignment cannot publish. Management needs no assignment.

For an instructor, a whole grade needs a grade assignment; a group must be covered by an assignment; every individually selected student must be covered; a session, class or assessment must have its entire eligible audience covered. An audience with anything outside scope is rejected whole: Edra never removes students silently and publishes the rest. Scope is checked again when a schedule publishes.

## Audiences

One announcement may combine several compatible selections:

1. **Entire academy** — current-year, non-archived student records.
2. **Grade** — Edra's levels; current placement.
3. **Group** — current placement in an active group.
4. **Session** — a started session's expected roster.
5. **Class** — an upcoming schedule occurrence's roster rule (current in-person records matching the schedule's audience).
6. **Assessment** — an assignment's or exam's existing audience and eligibility rules, not submitted or marked work.
7. **Individual students** — selected eligible annual records.
8. **Staff** — current active staff memberships, as a separate mode that never mixes with student-facing selections.

Student-based announcements go to **Students**, **Parents** or **Both**. Overlapping selections deduplicate. Parent delivery belongs to each annual record's parent report and is never deduplicated by phone number. The composer shows deduplicated counts of student records, parent reports and staff before publishing, and asks for confirmation for an entire-academy, staff-wide or large (over 100 recipients) publication. An audience with no recipients cannot publish. The audience picker never shows parent phone numbers.

## Attached records

An announcement may reference one academy record — a session, schedule, lesson, assignment or exam — attached the same way as records in concern messages: the paperclip opens the shared record search, and the chosen record shows as a card at the bottom of the message with its icon or lesson artwork, title and details, and a button to remove it. The paperclip is hidden while a record is attached; remove it to choose another. Staff see the record live and open its sheet or page; a removed or unreadable record shows as unavailable and the announcement stays. Students and parents see only the record's title and type as saved with the announcement, never a staff link. Records grant no access. Once published, the attached record is part of the announcement's history.

**Create announcement** on a session's details, on a session event in the staff calendar and in the menu of today's upcoming classes on Sessions opens the composer in place, over the current page, with that session or schedule attached and its audience (its group or grade, falling back to the session roster or the schedule's class audience) selected for review.

### Publication announcements

A lesson or assessment that students cannot see yet can hold a student announcement until it is released. Its card offers **Now** or **On publish**; choosing **On publish** hides **Schedule** and **Publish** and the footer offers **Save draft**. The announcement is checked like a schedule and stays in Drafts, showing which record it publishes with, until the record is released: a lesson's first publication, an assessment's lesson publication when it is attached to one, or a standalone exam's opening time. Within a minute of that, Edra publishes it as the person who saved it, with the usual authority and audience checks; a refusal becomes **Not published** with its reason. A record students can already see cannot hold an announcement.

## Staff experience

**Announcements** in the staff workspace navigation shows the unread count of received staff announcements. An icon switch in the site header chooses **Sent** (published and withdrawn), **Drafts** (drafts, schedules and failed schedules) and **Received** (staff announcements addressed to you, with an unread marker). Below it, search (title or audience) sits on the left and the status filter and **New** on the right. Announcements fill two columns as a bento layout on wide screens (one on narrow ones): each card keeps its natural height and starts directly below the card above it in its column. Each announcement is a preview card: author with profile picture, time, status (when not published) and Edited, title, message, attached records, audience, read progress (for those who manage it, and staff announcements) and reaction counts. Hovering a reaction shows who reacted, for the author, management and staff recipients of a staff announcement. Staff recipients react on the card. **Edit** and **Delete** (**Withdraw** once published) appear on hover or focus when permitted; editing a published announcement corrects its title and message. A received staff announcement is marked read once its card is seen. Empty lists and searches with no results show an empty state.

The composer is one dialog for new announcements, drafts, schedules and corrections. **Audience** is a searchable combobox whose choices become removable chips inside the field; management can also choose **Entire academy** or **All staff**, and staff replaces student audiences and vice versa. A Send-to menu picks students, parents or both. The editor groups the title and plain-text message, preserving paragraphs, with attached records below it. **Preview** shows the recipient presentation with the author's profile picture. The footer offers the paperclip to attach records, **Schedule** (revealing date and time fields; **Back** returns without discarding the message), **Save draft** and **Publish**. Recipient counts are checked before publishing and shown in the confirmation for academy-wide, staff-wide or large sends, not beside the field.

## Student experience

**Notifications** in the learning portal lists announcements from every connected academy, newest first, with unread markers and an unread count in the navigation. Its **Notes** filter is where announcements and, later, explicitly shared academic notes appear; academic notes are not part of this release.

An announcement opens as a **Shared note**: a centered dialog on wide screens and a full-screen view on phones, with the academy banner, the student's own grade and group, the author, publication time, title, body, reactions and attached records. Opening marks it read for that student. Students see only announcements delivered to their own current-year record in that academy; never drafts, staff announcements, parent-only announcements, other students' announcements or the audience. Online-access suspension does not hide announcements (like results and attendance); an archived record or a closed year does.

## Parent experience

Parents receive announcements through their existing private [parent report](parent-reports.md), as a subsequent extension of the first family release: a compact **Announcements** section after Latest activity, shown only when there is something to show, with the five most recent, older ones on request and the same shared-note presentation. It is separate from official attendance and performance; no calculation, activity ordering or historical outcome changes. There are no parent accounts, parent inbox, WhatsApp broadcasts, SMS or email.

Every request resolves the report link again: replaced and revoked links, archived records and closed years stop access; online suspension does not. Only parent-targeted announcements of that annual record appear. The parent can react and opening marks it read for that report. A parent reaction belongs to the report, not to a verified person. Staff previewing a report see the same section read-only: no reactions, and the parent's read state never changes.

## Reactions

One active reaction per recipient: choose an emoji, change it, or remove it. Quick reactions are 👍 ❤️ 😂 😮 😢 🙏, and any single emoji can be entered. Counts are grouped by emoji and the viewer's own reaction is highlighted. Reactions send no notifications.

| Viewer | Sees |
|---|---|
| Students, parents | Aggregate counts and their own reaction only; never who reacted |
| Author | Counts and identities |
| Management | Counts and identities |
| Staff recipients of a staff announcement | Counts and staff identities |

These rules are enforced in server responses and database functions; identities are never sent to student or parent browsers.

## Notifications

Announcements use their own recipient records as the inbox and read state; they do not create concern notifications or fake concern events, and concern notifications, preferences and read receipts are unchanged. Published student announcements appear in the student's Notifications with an unread count; published staff announcements appear in Received with the navigation badge. Opening revalidates access. Browser push and native push are not part of this release. Publication never depends on external delivery.

## Out of scope

Academic notes and their history, concern attachments, generic attachments, file/image/voice uploads, replies and comments, direct conversations, approval workflows, pinning and expiration, recurring announcements, analytics dashboards, unread reminders, marketing or bulk WhatsApp, SMS and email, native push, parent accounts, native mobile UI and general teaching-assignment management.
