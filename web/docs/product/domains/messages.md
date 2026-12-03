# Edra — parent messages

Approved by the owner for the first parent release, 2026-12-04. Session-archival rules confirmed 2026-10-13 still apply. Note messages are deferred with notes.

Edra sends academic WhatsApp updates to the opted-in primary parent contact on the student's annual record. The [parent report](parent-reports.md) provides the continuing academic view; messages bring official changes to the parent's attention.

## Events

- Finalized absence for an expected student in a mandatory session.
- Finalized replacement recovery of missed material.
- Announced exam and assignment results.
- Announced score corrections, retaining the previously announced and newly announced marks.
- Finalized corrections to absences already reported.

Each message identifies the academy, student and official event. Message content is preserved for the event rather than rebuilt later. Draft attendance, private marks, private changes and unchanged publications create no message. Optional-session nonattendance creates no absence message.

## Provider and sender

Messages use approved templates through the Meta WhatsApp Cloud API from an Edra-owned sender. Authentication messaging remains a separate workflow. Provider credentials stay server-side and webhooks are verified. Approved template IDs, supported languages and retry limits are confirmed before production delivery is enabled; the configured sender is first verified against authorized test recipients.

## Recipients and consent

Only the opted-in primary parent contact receives messages. Staff record the opt-in for the record's current parent phone. Consent and the authorized contact are rechecked before each send.

When the parent number changes, pending messages for the old number stop. The new number receives only events that occur after its opt-in. Every attempt preserves its actual recipient and outcome; updating a phone does not rewrite history. A missing opt-in never blocks academic finalization.

## Delivery

Finalization and announcement establish the official state and record the event. Delivery is independent: provider unavailability never undoes or delays official attendance or results. Message identity and event content are durable; enqueue, send coordination and webhook processing are deduplicated. Retries keep the message's identity.

Uncertain delivery is reconciled before any retry; an unresolved attempt stays uncertain rather than being treated as unsent.

Archiving a session stops its pending messages; messages already sent keep their history. Restoring the session does not replay stopped messages. Development academies never send external messages.

## Staff visibility

Parent notifications holds the academy configuration. Message log shows delivery status. Owners, Head Admins and Admins inspect permitted diagnostics and retry eligible failures. Instructors see the basic delivery status only.

Arbitrary broadcasts, SMS fallback and a parent-facing inbox are outside this release.
