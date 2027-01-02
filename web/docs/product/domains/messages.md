# Edra — parent messages

Approved by the owner for the first parent release, 2026-12-04. Session-archival rules confirmed 2026-10-13 still apply. Note messages are deferred with notes.

Edra sends academic WhatsApp updates to the primary parent contact on the student's annual record. Updates are always on (owner decision, 2026-12-04): there is no opt-in step and no switch to turn them off. The [parent report](parent-reports.md) provides the continuing academic view; messages bring official changes to the parent's attention.

## Events

- Finalized attendance (owner decision, 2026-12-28): Present and Late for every student marked so, and Absent for an expected student in a mandatory session.
- Finalized replacement recovery of missed material.
- Announced exam and assignment results.
- Announced score corrections, retaining the previously announced and newly announced marks.
- Finalized corrections of absences already reported, to Present or Late. Excused comes from the parent, so an absence corrected to Excused sends nothing. A reported absence corrected to Present or Late sends only the correction.

Each message identifies the academy, student and official event. Message content is preserved for the event rather than rebuilt later. Draft attendance, private marks, private changes and unchanged publications create no message. Optional-session nonattendance creates no absence message. A Present or Late message not yet sent stops when the attendance is corrected away from it.

## Provider and sender

Messages use the Meta WhatsApp Cloud API. Authentication messaging remains a separate workflow. Provider credentials stay server-side and webhooks are verified.

Owner decision, 2026-12-28: an academy sends from Edra's sender by default or connects its own WhatsApp Cloud API account instead.

- **Edra's sender** sends approved templates from Edra's template library. The library offers several wordings, each in Arabic and English, as matched sets: Attendance (Present, Late, Absent, absence correction), Results (result, score correction) and Recovery. The academy chooses one wording per set (Standard, Formal, Friendly or Brief) and one message language; English is the default. Present, Late and Absent messages name the session's start time rather than its date, since WhatsApp dates every message; Present and Late name the arrival time instead when the student checked in by QR. Approved template names, languages and retry limits are confirmed before production delivery is enabled; the sender is first verified against authorized test recipients.
- **An academy's own account** is connected by Owners and Head Admins with its phone number ID, WhatsApp Business Account ID, a permanent access token and the app secret. Edra verifies them with Meta before saving. The token, app secret and generated webhook verify token are stored as secrets, are never shown again, and are deleted when the account is removed. Admins see the connection status only.
- **Direct Send** (Meta utility messages without pre-approved templates) is an academy setting on its own account, because Meta reports eligibility only by rejecting a send. With it on, Edra sends the chosen library wording as text; a rejection turns it off and is shown. Without it, the academy chooses one of its own approved templates per update type; Edra lists only templates that fit the update's placeholders.
- Problems are attributed and shown: an account problem (expired token, locked or unpaid account, unregistered number) pauses the account, a template problem flags that update type, and a Direct Send rejection turns Direct Send off. Affected messages wait until the problem is fixed instead of failing; they never fall back to Edra's sender. Edra re-checks connected accounts daily, hourly while paused.
- Delivery receipts for an own account require the academy to point its Meta app webhook at the academy's Edra callback URL with its verify token.

## Recipients

The record's current primary parent phone receives messages. The contact is rechecked before each send.

When the parent number changes, pending messages for the old number stop; later events go to the new number. Every attempt preserves its actual recipient and outcome; updating a phone does not rewrite history.

## Delivery

Finalization and announcement establish the official state and record the event. Delivery is independent: provider unavailability never undoes or delays official attendance or results. Message identity and event content are durable; enqueue, send coordination and webhook processing are deduplicated. Retries keep the message's identity.

Uncertain delivery is reconciled before any retry; an unresolved attempt stays uncertain rather than being treated as unsent.

Archiving a session stops its pending messages; messages already sent keep their history. Restoring the session does not replay stopped messages. Development academies never send external messages.

## Staff visibility

Parent notifications is one settings page: for Owners, Head Admins and Admins it shows that updates are on, the sender and its status and the message language (Owners and Head Admins change them), and for every staff role its Message log shows delivery status. Owners, Head Admins and Admins inspect permitted diagnostics and retry eligible failures. Instructors see the basic delivery status only. Parent updates is a separate main staff page for Owners, Head Admins and Admins listing every message with its template and the message language; Owners and Head Admins change them through a template library.

Arbitrary broadcasts, SMS fallback and a parent-facing inbox are outside this release. Staff [announcements](announcements.md) added later reach parents only through the parent report; they create no WhatsApp message.
