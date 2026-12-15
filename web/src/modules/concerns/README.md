# Concerns

Product authority: [concern threads](../../../docs/product/domains/concerns.md).

The foundation migration owns `concerns`, `concern_participants` and append-only
`concern_events`. Browser roles have participant-scoped reads and no direct writes.
`concern_has_access(academy, concern)` checks the current session, active academy
membership and participation; leadership has no implicit read bypass.

Trusted concern RPCs must call `edra_private.require_concern(academy, concern,
write, manager)` before reading or writing. It locks the concern row for lifecycle
serialization, checks live authority, and rejects writes while settled. Lifecycle
and membership commands must use the same lock. Read-state updates pass `false`
for write, allowing mandatory receipts on settled concerns.

Participants capture the academy membership creation timestamp. Removal and
rejoining the academy cannot silently restore participation; explicit addition
updates that captured identity. Suspension denies access through the live
membership guard. Membership and lifecycle changes append events rather than
discarding history. New participants can read the full retained conversation.

`contracts.ts` supplies limits, media descriptors and event/notification targets
for messaging, panel, media and notification slices. Media descriptors contain no
public URL; delivery adapters must recheck current authority. Durable events must
be inserted in the same transaction as the action, with a unique event identity.

## Messaging (EDRA-293)

`concern_messages` holds text, reply links and validated participant mentions;
`concern_reactions` holds emoji reactions; `concern_participants.last_read_seq/read_at` are the
mandatory, forward-only read receipts. Every write locks the concern, so each message gets the next
`seq` (stable order and paging) and every send/edit/delete/reaction gets a new `revision` from one
sequence, committed in order per concern. `concern_message_changes(after_revision)` therefore
recovers everything missed after a reconnect with no gaps or duplicates.

Commands (server functions in `actions.ts`, database functions of the same intent): `createConcern`
(minimum manager creation: title, opening message, selected active staff or whole-team snapshot,
creator included, atomic events), `sendConcernMessage`, `editConcernMessage` (author, 300 seconds by
the database clock), `deleteConcernMessage` (author, anytime while ongoing; text, mentions and
reactions removed, replies keep the placeholder), `setConcernReaction`, `markConcernRead`
(allowed when settled). Caller-chosen ids make every create/send retry return the original.
Conversation writes are refused on settled concerns. Sends, edits and deletions append durable
`concern_events` (ids and mentions only, no text) in the same transaction for notifications.

Browser reads (`queries.ts`) call `concern_detail`, `concern_messages_page`,
`concern_message_changes`, `concern_inbox`, `concern_unread` and `search_concerns`; each
rechecks live participation. Keys start with `["concerns", academyId, userId]`. The panel's
inbox, search and unread total pass a null academy to read every academy the caller is an active
member of (keys `["concerns", "all", userId, …, ...academyIds]`); rows carry `academyId` and each
chat opens in its own academy. One inbox channel is joined per academy. A `forbidden`
read or command forgets that concern's cache. `useConcernLive` joins the private
`concern:<academy>:<concern>` channel; `useConcernInboxLive` joins `concern-inbox:<user>:<academy>`.
Broadcasts carry only ids and revisions, never content; typing is a database-attributed broadcast (see below), shown only for current
participants and expired on the viewer's clock. Channels rejoin every 20 minutes to re-run
authorization, and a degraded channel falls back to polling the change feed. Closed thread
windows stay cached for 30 minutes: the inbox channel keeps them current, and reopening shows the
window at once, after the usual access recheck, then catches up from its cursor.

Attachments and voice notes (EDRA-294) fill the message `attachments` array; see "Media" below.
Notification delivery (EDRA-296) lives in `src/modules/notifications` (see its README). Generated database types and
database assertions are verified against the disposable CI database, not a shared
cloud reset or local developer stack.

## Staff room

Migration `20261128200000_concern_staff_room.sql` gives each academy one `concerns.staff_room` row
(unique per academy). An `academy_memberships` insert trigger creates it on demand and adds or
re-captures the member, so new and rejoined staff join without events or notifications. Triggers
refuse settling, renaming and participant removal with `not_permitted`; `concern_detail` reports
`canManage = false` for it. `concern_inbox` returns it first with `pinned: true` on the first page
only, so `(updated_at, id)` cursors on later pages stay stable.

## Authority and lifecycle (EDRA-292)

Migration `20261105023758_concern_lifecycle.sql` adds, all under the shared concern lock:

- `add_concern_participants(academy, concern, user_ids, request_id)` and
  `remove_concern_participant(academy, concern, user_id, request_id)`: participating Owner/Head
  Admin/Admin, ongoing only. Added staff must be active academy members; adding captures their
  current membership identity, so readdition after removal or rejoining is always explicit. Added
  staff read the full history. Rows are never deleted: `removed_at/removed_by` hold current state,
  `participant_added`/`participant_removed` events hold the history. No role hierarchy beyond the
  product rule; instructors only participate.
- `settle_concern(academy, concern, outcome, expected_version, request_id)` and
  `reopen_concern(academy, concern, reason, expected_version, request_id)`: participating
  leadership; written note required (1–4000 characters). `concerns.version` counts lifecycle
  transitions only (messages and membership do not move it), so a decision made on an older state is
  refused as `stale`. Every outcome and reason stays in its `settled`/`reopened` event.
- `recover_concern(academy, concern, request_id)`: current academy Owner only (Head Admin/Admin get
  `forbidden`), targeted by id, allowed when settled. It appends `owner_recovered`, makes the Owner a
  participant and returns `{ recovered }` (false when already a participant). Nothing lists, searches
  or previews private concerns before recovery; inbox/search stay participant-only. No mute or
  subscription changes are made for the Owner.
- `concern_history(academy, concern)`: participant read of created/membership/recovery/settle/reopen
  events with names and notes, oldest first, without silent truncation.
- `concern_detail` now also returns `version`, `settledBy`, `settledByName` and `canManage` (the
  caller's live manager role; presentation only).

Request ids are reserved transactionally in a private request ledger, including successful no-op
commands, and recorded in changed-action events. A retry by the same actor with the same command
and payload returns current state; reuse with another actor, command or payload is `conflict`. A management refusal
for a participant who lost their role is `not_permitted` (the panel refreshes capabilities), distinct
from `forbidden` (access ended: the panel forgets the concern). Unknown recovery targets are
`concern_not_found` for the Owner only. Events are appended in the same transaction for the later
notification adapter (EDRA-296); nothing is dispatched here.

Typing is server-attributed: `set_concern_typing(academy, concern, typing)` checks live access (and
`ongoing` for `true`) and broadcasts `{ userId, typing }` with the caller's own id on the concern
recipient-specific topic. Presence policies on concern topics are dropped; clients can receive
broadcasts only. A private per-user tick limits repeated typing broadcasts on the server.

Revocation: a participant removal broadcasts `participants`, so an honest removed client refetches
detail, receives `forbidden`, forgets the concern cache and closes the conversation and its channel.
Suspension/academy removal is handled by the academy `MembershipGuard`, which unmounts the academy
scope. Delivery selects current active participants for personal channels
`concern:<academy>:<concern>:<user>` and the user's inbox, so an already-joined revoked socket
receives no subsequent message revisions or typing identities. Membership share locks order
delivery before suspension/removal. The removed participant receives only a content-free
revocation hint for client cleanup. Every read and command still rechecks access. This routing
has SQL/client assertions pending disposable CI and still needs true multi-user socket evidence.
Suspended participants remain visible in People for authorized removal, but cannot be mentioned,
shown as typing or receive activity.

## Floating text panel (EDRA-295, Batch 1)

`ConcernPanelProvider` mounts inside the persistent academy layout, under the existing auth and
QueryClient providers. It composes the existing shadcn FloatingSheet: modeless at desktop widths,
full-screen modal below 768px. The centered Dialog alternative would obscure the academy page;
the edge panel preserves navigation context and compact list/chat switching. React Activity keeps
an opened panel's local form/scroll state while collapsed and pauses its effects/subscriptions.
Nothing is persisted to browser storage. Academy/account/preview keys reset the entire panel;
cleanup cancels/removes the prior concern scope. Commands and incremental/older reads fence both
browser generations and replaced cache entries, including leave-and-return races.

Public activation: `useConcernPanel()?.openConcern({ academyId, concernId, messageId? })` returns
`opened`, `different_academy` (not one of the caller's academies), `unavailable` or `superseded`. It always rechecks current access
before displaying content, including when detail is already cached. A future notification adapter
must route to the appropriate academy before calling it, handle `different_academy`, and never
present notification payload text as current authorized content. ID-only message activation pages
until the message is found; search supplies the sequence for a more direct historical page read.
`loadConcernPage` and `loadConcernTarget` are also public loaders. Callers of the latter provide a
current-scope fence for navigation work. Search jumps bridge missing pages and preserve the live
revision cursor/newer revisions. They do not acknowledge unseen newer messages.

Implemented UI: server unread totals on the collapsed launcher; paginated Ongoing/Settled inbox;
debounced permitted concern/message search; manager creation with active staff/whole-team snapshot
and automatic creator inclusion; text and explicit HTTP(S) links without enrichment; replies,
participant mentions, arbitrary emoji reactions, author edit/delete controls, edited/deleted states;
settled outcome/read-only presentation; live status, reconnect and generic advisory typing activity;
mandatory avatar receipts with name/time disclosure. Only intersecting messages in the open,
focused panel advance read state. Query/refetch failures preserve safe conversation state while
writes are disabled when detail authority could not be refreshed. Retry UI keeps create/send IDs
and payloads; unconfirmed commands cannot be edited into a duplicate attempt.

Component extension points: `panel.tsx` owns entry/list/create/chat composition and authorization;
`conversation.tsx` owns status/outcome/history/receipts; `composer.tsx` owns the text send attempt;
`message.tsx` owns author/reply/reaction controls. Add lifecycle commands to the conversation header
and outcome area, participant/history management as real authorized surfaces, media to the composer
and message body, and notification preferences/activation through the panel context. No placeholder
buttons claim those actions exist.

The chat title opens settings with participants and the copyable concern ID. Back returns to the draft in chat. Participating
leadership sees Settle/Reopen (written outcome or reason, kept through stale/failed attempts; an
uncertain result retries with the same request id and version) and, while ongoing, Add people
(active non-participants from the staff catalog) and confirmed removal. History lists membership,
recovery, settlements and reopenings with their notes. Every participant can copy the concern ID.
The Owner gets a Recover concern view (ID or any link containing it) and, when an opened concern is
denied, a prefilled recovery form; recovery then reopens through the access-rechecking activation.

Mute and browser push controls plus in-app/browser notification routing/delivery are implemented by
EDRA-296 (conversation header mute; header notification popover with the push switch). Media controls are described under "Media" below. Typing remains labelled generically. Database types for the messaging and EDRA-292 schema now come from the disposable CI `database-types` artifact (run 41973557672); see "Types" under Media for the remaining provisional entries.

Acceptance contract/task notes are recorded on EDRA-295. Vitest exercises actual panel consumers
with one real QueryClient and mocked domain transport, including navigation/close persistence,
academy/account/preview and late results, retry IDs, editing/deletion/settled state, mentions/reactions,
remote search recovery/history jump and visible/focused receipts. Query tests cover optional-read
budgets, debounce/late searches, contiguous target windows/cursors and removed/recreated caches.
These are client interaction/cache checks, not multi-user backend or visual proof. No server,
local database or SQL fixture suite was started. Visual review (both themes, 360/1440px and reflow)
and the complete multi-user journey remain unavailable and required for final integration.


Batch-1 local verification (2026-11-05) uses the required placeholder public Supabase environment
for production builds. Lint has no errors and 12 unrelated baseline warnings; typecheck passes.
Targeted consumer/query/live/staff tests pass, with actual channel cleanup/reconnect simulated at
the client boundary. The parent must review and commit/push this slice before its CI evidence can
be attached to a new head. The existing draft PR remains #67; this slice does not mark the issue Done.

## Media: attachments and voice notes (EDRA-294)

Migration `20261105053033_concern_media.sql` adds the private `concern-media` bucket (25 MB object
limit, no MIME allowlist, no browser Storage policies) and `concern_attachments`
(pending → ready → bound, any → removed; removal is final). Browsers cannot read the table;
descriptors reach clients only inside message JSON and contain no path or URL.

Flow (retry-safe by caller-chosen attachment id; every write takes the concern lock first, then
the attachment, like sends, deletion and lifecycle commands):

1. `startConcernUpload` → `reserve_concern_attachment` under the concern write lock: participant,
   ongoing, 1 B–25 MB, name without path separators/control characters, at most 20 unsent uploads
   per person per concern. Each pending result records `upload_expires_at` (now + 3 h: the
   provider's default 2-hour signed upload lifetime, documented in the installed storage-js, plus
   margin). The server then signs a one-time upload URL for a fresh object (no upsert, so stored
   bytes are never replaced). `url` is null once accepted, and also when signing is refused but the
   object already exists (an earlier attempt's bytes arrived): the client then goes straight to
   verification with the same id instead of failing forever.
2. The browser PUTs the bytes with real progress/abort (`upload.ts`).
3. `finishConcernUpload` → `concern_attachment_upload` (caller's own open upload, live session and
   write access), then the server reads the stored bytes with the service role: size must equal the
   reservation; files are typed by magic bytes (JPEG/PNG/GIF/WebP/PDF, else
   `application/octet-stream`); voice notes are measured by `probe.ts` (below) and must be at most
   300 s exactly; the measured length is stored rounded up to 0.01 s. Service-role
   `verify_concern_attachment` locks the concern, re-reads the attachment, and accepts only a
   still-pending upload in an ongoing concern whose uploader is still a current participant with
   live membership and the captured membership identity (`concern_settled`/`forbidden` otherwise).
   Discarded, expired or rejected uploads are never resurrected; rejection (cleanup) stays allowed
   when settled.
4. `send_concern_message(..., p_attachment_ids)` binds up to 10 of the caller's own ready, unbound
   uploads from this concern/academy in the same transaction and concern lock as the send; racing
   sends cannot share an upload. Media-only messages have `body = null` with `deletedAt = null`:
   only `deletedAt` makes a tombstone. Creation's opening message still requires text.
5. `discardConcernUpload` removes the caller's unsent upload (allowed when settled).

Edits keep bound media (a media message's text may be cleared). Deletion marks its media removed in
the same transaction: message JSON, quotes (`replyTo.media`), inbox (`last.media`) and search
(`media`, live attachment names) stop describing it, and retrieval/binding stop immediately.

Voice formats: Opus only, in WebM or Ogg. `probe.ts` fails closed unless the file is one
well-formed stream it fully accounts for: WebM needs the EBML header, exactly one TrackEntry
(audio, `A_OPUS`, declared before any block), unlaced Simple/Blocks of that track only, no
ContentEncodings/encrypted/virtual blocks/slices, and no truncated or unknown-size elements other
than Segment/Cluster; Ogg needs one logical stream, OpusHead then OpusTags, consistent
beginning/continuation flags and no truncated page or open final packet. Every audio packet's
length comes from its own Opus TOC (invalid TOCs or >120 ms packets are refused); the duration is
the maximum of that packet sum, the timestamps/granule and any declared duration, so understated
headers cannot hide audio. MP4/AAC is refused because its timing comes from uploader-controlled
tables; the recorder only offers WebM/Opus or Ogg/Opus (Chromium/Edge, Firefox, Safari 18.4+) and
tells other browsers voice notes are unsupported. It stops at 4:58 so container overhead stays within
the exact server limit. Synthetic fixtures exercise these rules; they are not proof against every
adversarial file, and real recordings from each engine still need browser verification.

Retrieval: `GET /api/concerns/<academy>/<concern>/<attachment>` (`media.server.ts`). Each request,
including every Range request while seeking, calls `concern_attachment_access` as the signed-in
caller (current membership + participation + bound + message not deleted; settled concerns stay
readable) before the service role streams Storage bytes with the Range header forwarded. Responses are
`private, no-store`, `nosniff`, same-origin CORP, no-referrer; only proven image/PDF/voice types are
inline and everything else is `application/octet-stream` attachment with a sandbox CSP.
`?download=1` forces a download. No signed or public read URL is ever issued.

Cleanup: Supabase Cron `edra-concern-upload-expiry` (every 10 minutes, ≤500 rows) removes unsent
uploads older than 24 hours, skipping rows a send has locked. Physical deletion runs without user
traffic in the Worker's Cron Trigger (`wrangler.jsonc` `triggers.crons`, every 15 minutes →
`src/server.ts` `scheduled` → `runConcernMediaMaintenance`, ≤10 batches of 50): it leases removed
objects whose upload URLs have all expired (`claim_concern_media_purge`, 10-minute lease), deletes
them through the Storage API and marks them purged. Waiting for `upload_expires_at` means a
still-valid URL can only recreate an object before its purge, never after. SQL cannot delete
Storage objects and this project has no pg_net/vault. Requires the existing `SUPABASE_SERVICE_ROLE_KEY`
Worker secret; without it uploads, retrieval and purge fail closed (`unavailable`/503/no-op).

Client: `useConcernMedia` (start/finish/discard with scope/cache fences), `components/use-uploads.ts`
(per-item progress, cancel → abort + discard, retry reusing the id while the server might hold the
bytes and renewing it after a definite refusal), `recorder.tsx` (feature detection, review/playback/
discard/attach, blocked/missing/busy/unsupported microphone messages, recovery through permission
change or Try again; collapsing the panel, closing or leaving stops the microphone, discards the take
and releases late streams/object URLs), `voice.tsx` (play/pause, seek, 1×/1.5×/2×, playback failure
with download), `attachments.tsx` (image preview opening full size, PDF Open/Download, other files
Download). The composer keeps the uncertain send's text, reply, mentions and attachment ids until
Retry or a definite refusal; uploads in progress block sending. Pending uploads continue while the
panel is collapsed; late results from a previous browser scope are ignored. Unsent uploads left by a
lost scope, settlement or an unmounted conversation expire on the server.

Notification contract for EDRA-296: `message_sent` events now record `attachments` (ids, in order)
and `voice` (boolean) beside `seq`/`mentions`; no text, names or URLs. Build previews by reading the
current message at delivery time: `body` when present, otherwise `concernMediaLabel(
concernMediaSummary(message.attachments))` ("Voice note 0:42", "Attachment", "N attachments"). Deleted
messages expose no attachments, so a late delivery cannot describe removed media. Event ids
deduplicate delivery.

Types: `database.types.ts` was regenerated from the disposable CI `database-types` artifact
from run 41979631658 at media commit `41d6d9cca3321f6f94f95156170b0d18c032666d`.
This includes `concern_attachments` and all media function signatures, replacing the handwritten
media placeholders. Nullable `p_body` is passed with a documented cast because generated argument
types omit nullability. Uncommitted notification signatures belong to the unfinished EDRA-296 slice.

Media verification (2026-11-05, local): Vitest covers byte sniffing, Opus TOC validation, WebM/Ogg
measurement with understated headers/granules/timestamps, the 300/300.02 s boundary and fail-closed
lacing, multi-track/multi-stream, foreign-track, encoded, invalid-TOC, truncated and incomplete
inputs (`probe.test.ts`); delivery authority, revoked/deleted 404s, octet-stream/sandbox/no-store
headers, Range passthrough, forced download, signing after reservation, existing-object recovery,
exact limit with rounded-up storage, MP4 refusal, settled acceptance and scheduled purge batching/
failure/credential handling (`media.server.test.ts`); panel consumers for media labels, media-only
messages vs deletion placeholders, image/PDF/download links, voice speed, progress, media-only send
with an uncertain retry reusing ids, limits, upload retry/renewal and recovered verification,
cancel/discard, late scope results, unsupported/blocked/recovered microphone, review/attach and late
permission release (`components/media.test.tsx`). SQL `concern_media.sql` (including verification
denials when settled, revoked or discarded, and purge deferral until upload URLs expire) and races
CN12–CN16 passed in disposable CI run 41979631658, along with all six required jobs. Unverified: real
recordings and playback per browser engine (including Safari 18.4+ WebM), Storage Range and
existing-object signing behaviour against the hosted project, the deployed Cron Trigger, visual
review (both themes, 360/1440 px) and the multi-user journey.

## Notifications (EDRA-296)

`set_concern_muted(academy, concern, muted)` (`useConcernLifecycle().mute`; no longer offered in the
conversation header) is the caller's own preference, allowed when settled; detail `muted` reflects it. Muted
participants get no ordinary message alerts (in-app or push); mentions, being added, settlement and
reopening still notify, and unread counts are unchanged. `set_concern_focus(academy, concern|null,
tab)` is sent every 20 s by `components/use-focus-signal.ts` while the conversation is open in the
panel, the document is visible and the window focused, and cleared at once when any of those stop.
Commands that can notify (`createConcern`, `sendConcernMessage`, add participants, settle, reopen)
pass `notify` to `runConcernCommand`, which schedules push dispatch after the response with the
Worker's `waitUntil`; the per-minute Cron Trigger retries. Recipients, previews and authority are in
the database; see the notifications module README.

## Records

Product rules: [academy records](../../../docs/product/domains/concerns.md#academy-records). Migration
`20261223160000_concern_records.sql` adds two independent models over one live projection.

- **Projection.** `edra_private.concern_record(academy, kind, id)` resolves one record of the academy for the current
  caller, or null when it does not exist there or the caller is not an active member: `{kind, id, label, info, at,
  destination, assessment, student}`. Kinds: `student` (academy student profile; `destination` is its latest annual
  record), `group`, `session`, `schedule`, `assignment`, `exam` and `content_lesson`. Historical messages can still display retired references.
  Only academy-local staff metadata is projected (names, titles, levels, times, scores), never contacts, answers,
  drafts or parent data. Readers get `concern_record_json`: the projection or `{kind, id, label: null}` (unavailable).
  Nothing is snapshotted, so renames show at once and removed records become unavailable.
- **Message records.** `concern_message_records(message, position, kind, entity_id)` (no browser grants). The single
  `send_concern_message(..., p_records jsonb default '[]')` signature takes up to 10 distinct `{kind, id}` with text,
  files or alone; every record must exist in the concern's academy (`record_unavailable`). Any participant, formal
  concerns, private chats and the Staff room. Retries return the original; edits keep records (and may clear the text
  of a records-only message); deletion hides them. Message JSON gains `records`; the media summary gains
  `records` (count, `count` 0 for a records-only message) so quotes, the inbox and push say "Record"/"N records".
  `message_sent` events record only the record count.
- **Concern records.** Existing `concern_links`, formal concerns only. `update_concern_links(academy, concern, add,
  remove)` is the settings command: participating management, ongoing only (`not_permitted` for instructors, the Staff
  room and private chats; `concern_settled` when settled). Removals then additions in one transaction, idempotent, at
  most 50, each change a `record_linked`/`record_unlinked` event (history `record` is the live record), followed by a
  content-free `links` broadcast to current participants. `link_concern_entity`/`unlink_concern_entity` now follow the
  same rule (previously any participant). `create_concern_with_records` creates and links in one transaction; a retry
  never re-adds removed records.
- **Picker.** `concern_link_candidates(academy, concern | null, kind, query)`: a participant read for a concern, or
  management only with a null concern (creation). Picker kinds replace `assignment`/`exam` with `assessment`.

The web picker uses `concern_record_search(academy, concern, query, offset)` with the same authority checks. It interleaves equally relevant matches across types in pages of 36. Student results add primary group to level. Selected records and overlapping pages are deduplicated by kind and ID.

Web: `RecordPicker` (one search across all types) is shared by the composer, concern settings and creation. Both chat attachment searches put matching linked records first in strip order, excluding unavailable and already staged records. The composer has one Attach menu for Photos, Files and Edra record. Typing `#` in the composer opens the same `RecordSearch` at the caret, using the text after `#` as the query. Picking with a click, Enter or Tab consumes the query and stages a message attachment. Blur hides suggestions until the editor regains focus. Escape dismisses them and leaves the text intact. Photos filters the file chooser to images. Files accepts any supported upload. Staged records stack full width above the editor (scrolling past 10rem), as do staged non-image files; message record cards fill the message column.
`RecordCard` uses `inline` for messages and settings. The `strip` variant shows the title, available level and a type icon or lesson artwork. `concern_record_json` supplies shared lesson artwork (including nearest section inheritance) and uniform assessment levels for search, settings and chat. `RecordIcon` renders the same tile throughout. Assessments without a single level fall back to their type. Cards open the
entity sheet through the academy `SheetStackProvider` (which now wraps the panel) in the active academy, else the
record's page in its own academy; unavailable cards open nothing. `ConcernRecordStrip` sits under the panel header:
one or two cards fill the width, sharing it equally. Three or more use `min(17rem, 85%)` cards with snap scrolling, arrows and an `n / total` position. The strip collapses to a count.
`ConcernRecordSettings` (inside settings for participating management while ongoing) edits a draft of linked records, offers
records from the conversation, and saves through `updateLinks` with the uncertain-retry attempt pattern. Live:
`links` broadcasts refetch records and history; focus also refetches records. Message records reflect the thread
cache until the message is refetched; strip and sheet cards are read fresh.

Acceptance states: no records (no strip, settings shows "No linked records"); loading and failed reads with retry;
unavailable record; records-only, text and files mixed; send failure keeps records for Retry send; settings save
failure keeps the draft with Retry for uncertain results; settled read-only strip; Staff room/private chat without
strip or settings; cross-academy chat cards open the record page in its academy. Developer data: `concern-records`
script and `concern.*`/`records.search` operations ([guide](../../../docs/technical/dev-data-cli.md#message-records-in-a-concern)).

Verification: Vitest (`actions`, `v1`, `live`, `panel`, notifications dispatch, development CLI); SQL
`supabase/tests/concern_records.sql` runs only in the disposable CI database. Database types for the new functions
and table were edited by hand to match the migration and must be replaced by the CI `database-types` artifact.

## Bearer API

`v1.ts` serves `/api/v1/academies/{academyId}/concerns/**` and `/notifications/**` for native clients ([OpenAPI](../../../docs/api/concerns.openapi.yaml)). Command functions in `actions.server.ts` and `media.server.ts` take an optional `Authority`; the cookie server-function wrappers accept one argument only, so browsers always act as their cookie session.
