# Edra — parent messages

Pre-approved working draft, 2026-10-11. The owner will re-review it with the master thread before implementation planning. Recommendations and open decisions are not final implementation requirements.

On 2026-12-04 the owner confirmed the sender, consent, recipient changes, absence corrections and uncertain-delivery policies for the first family release. Notes are deferred. Authentication delivery remains a separate integration.

Edra proactively communicates important academic events to the primary parent contact on the student's annual record. The parent report provides the continuing academic view; messages bring relevant changes to the parent's attention.

The initial communication flows cover:

- Finalized absence for an expected student in a mandatory session.
- Finalized corrections to absences already reported to the parent.
- Finalized replacement attendance resolving missed material.
- Announced assessment results and announced corrections.

Shared parent-visible notes and their corrections belong to a future release.

Draft attendance and private marks do not send messages. Optional-session nonattendance does not generate a mandatory-absence message. Assessment messages follow the announced result rather than every individual saved mark.

Confirmed session-archival rule, 2026-10-13: stop pending unprocessed parent-message effects from an archived session, preserving sent messages and delivery history. Requests already sent to a provider retain their actual or uncertain outcome; archival cannot recall them. Restoration does not resend previous messages or create another attendance announcement. This rule does not settle the remaining provider/retry/contact policies below.

### Message content and recipients

Messages identify the relevant academy, student and academic event. Result corrections retain the previously announced and newly announced marks so the parent can understand the change. Message content is preserved for the event rather than rebuilt later from academic data that may have changed again.

Delivery records retain the contact used for each attempt. Updating a parent phone does not rewrite previous messages or delivery history. If a record lacks a usable recipient, staff see the delivery problem; Edra does not invent a recipient or prevent valid academic finalization. This exception does not relax the required contact validation for new student records.

Send only to the opted-in primary parent contact. When their number changes, stop pending messages for the old number. Start delivery to the new number only for new events and only after that number has opted in. Preserve the actual or uncertain outcomes of attempts already submitted to the provider.

### Delivery and staff visibility

Proactive parent delivery uses approved templates through Meta WhatsApp Cloud API from an Edra-owned sender. Each academic event retains its academy identity and authorized recipient. Authentication messages remain a separate workflow.

Finalization and result announcement establish the official academic state and record the communication event. External delivery proceeds independently. A provider failure does not undo official attendance or results.

Staff can see whether delivery is pending, successful, failed or uncertain. Owners, Head Admins and Admins can inspect permitted diagnostics and retry eligible failed deliveries. Instructors see the basic delivery outcome without provider credentials or diagnostic details.

Retries preserve the message's identity rather than creating another academic announcement. Reconcile uncertain delivery before retrying. Keep unresolved attempts uncertain. Unchanged academic finalization or announcement does not create duplicate messages.

Delivery history supports staff operations. It is not a separate parent-facing inbox. Arbitrary broadcasts and SMS fallback are outside this MVP communication scope.

## Production configuration and deferred scope

Confirm the template IDs, supported languages and retry limits before production delivery.

Note withdrawals remain with the deferred notes scope.

Exam messages follow their final announcement rules. General academy/student announcements need separate scope review; this draft does not define arbitrary broadcasts.

Evidence: existing communication scope, NTF invariants, permission matrix and Linear EDRA-172/175/179. Attendance and assignment READMEs state their effect outboxes have no consumers yet; working delivery is not verified. No provider setup, runtime or cloud checks.
