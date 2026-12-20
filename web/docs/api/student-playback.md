# Student player, materials and lesson access for native clients

How the native student app plays lesson videos, opens documents and answer material, saves watch progress, redeems coupons and activates the annual extension. Exact schemas are in the [student playback OpenAPI](student-playback.openapi.yaml). Product rules: [learning access](../product/domains/learning-access.md), in particular [video playback](../product/domains/learning-access.md#video-playback), [required lesson order](../product/domains/learning-access.md#required-lesson-order), [extensions](../product/domains/learning-access.md#extensions-and-manual-grants) and [coupons](../product/domains/learning-access.md#coupons). Read the lesson first through [student lessons](student-lessons.md#lesson-detail). Transport, credentials and session handling are the same as [student onboarding](student-onboarding.md#transport-and-credentials). Source contract only; see [Deployment and gaps](#deployment-and-gaps).

All paths start with `/api/v1/student/academies/{academyId}/lessons/{lessonId}`. Item ids come from the lesson detail's `items`.

## Authority

- Student bearer tokens only, as for the lesson reads: `401 UNAUTHENTICATED`, `400 AMBIGUOUS_AUTHENTICATION` for bearer plus cookie, `403 STUDENT_ACCOUNT_REQUIRED` for staff accounts.
- Each call first checks that the academy is one of the caller's connected academies and can learn now. Anything else answers `404` (not connected) or `403 LEARNING_UNAVAILABLE` with `details.reason` `suspended`, `not_started` or `no_current_year`, before any lesson is read.
- The database then derives the student and annual record from the token and rechecks publication, audience, current access, answer qualification and, for explanation videos, the required lesson order. This happens on every call, including renewals and progress saves. Flags from earlier reads grant nothing.
- No response contains provider asset or playback ids, storage paths, signing keys or service credentials. Video credentials are signed URLs. Documents are short-lived private links.

## Opening material

`POST …/items/{itemId}/authorization` (no body) returns credentials for one `explanation`, `document` or `answer` item.

| Response | Use |
| --- | --- |
| `kind: video`, `source: stream` | Play `stream_url` (HLS). `thumbnail_url` is the poster. `storyboard_url` is `null`: the provider publishes no WebVTT seek storyboard. |
| `kind: video`, `source: youtube` | Embed `youtube_id` in the platform YouTube player. |
| `kind: video`, `source: placeholder` | The video is ready but has no provider media yet. Show it as unavailable, without retrying in a loop. |
| `kind: document` | Open `url` immediately in the private document viewer. Do not store, cache or share it. |

- `expires_at` is the latest moment these credentials work. Video URLs last at most 15 minutes and never beyond the student's access expiry. Document links last at most two minutes. Answer material lasts at most 15 minutes.
- **Renewal.** Repeat the same request to renew before `expires_at`, when reopening an item, or when the player reports an authorization failure. Continue at the current position. Every playlist and segment request checks the URL's token, so a player that cannot swap the renewed URL into later requests reloads the new `stream_url` at the current position. A progress session can continue across renewals.
- **Refusal stops playback.** `403 LESSON_ACCESS_REQUIRED` means access expired or was revoked, or there is no grant. `409 LESSON_ORDER_REQUIRED` means an earlier required lesson is unwatched. `409 MATERIAL_UNAVAILABLE` means the item is not ready, has been replaced, has the wrong kind or is not qualified as answer material. For any of these, stop playback, discard the credentials and read the lesson again for its state, blocker and access. Never infer access from a full progress bar.
- `503 SERVICE_UNAVAILABLE` with `details.reason: provider` means the video provider, document storage or server playback configuration failed. Keep the student's place and offer retry. Other `503`s are ordinary outages.

## Watch progress

Watch credit is server side. The server unions the reported watched ranges into unique coverage, so replayed seconds never count twice. An explanation counts as watched at 90% of its measured duration.

1. `POST …/progress-sessions` with `{"item_id": "…"}` opens a session for an explanation or answer video, after the same checks as authorization. It answers `201` with `session_id`, `tracked`, `duration_seconds` and the saved `position_seconds` to resume from. Each call opens a new session and makes it the one that moves the resume position. Open one per playback, not per retry of a checkpoint.
2. `tracked: false` (`duration_seconds: null`) applies to a YouTube video whose duration is unknown. Play it without saving checkpoints. It earns no watch credit and never holds up later lessons.
3. `PUT …/progress-sessions/{sessionId}` with `{"sequence", "position_seconds", "ranges"}` saves a checkpoint. `ranges` holds up to 100 `[from, to]` second pairs actually played since the last acknowledged checkpoint. Exclude seeks, pauses and buffering. `position_seconds` is the current position. The response carries the saved `position_seconds`, total unique `watched_seconds`, `duration_seconds` and `completed`.

**Sequence and retry.** Start `sequence` at 1 for each session and increase it by one for every new checkpoint. Keep one checkpoint in flight. The server applies only a sequence greater than the last one it accepted for that session. After a timeout or lost response, resend exactly the same body with the same sequence. If the first attempt was applied, the repeat changes nothing and returns the current totals. Keep a checkpoint's ranges until it is acknowledged, then send them with the next sequence if the save failed. Never reuse a sequence for different ranges, because the server ignores it. Save about every five seconds during playback and when pausing, leaving the player or moving the app to the background.

**Refusals.** `409 PROGRESS_UNAVAILABLE`: `details.reason` `session` means the session is unknown, belongs to someone else or does not belong to this lesson, or the material is no longer available. `content_changed` means the item's video was replaced. In both cases, open a new session. `duration` means the duration cannot be measured, so play without tracking. `403 LESSON_ACCESS_REQUIRED`, `409 LESSON_ORDER_REQUIRED` and `LEARNING_UNAVAILABLE` stop playback as above. `400 INVALID_REQUEST` covers a malformed checkpoint, or a position or range beyond the video's duration.

## Coupons and the annual extension

Both operations require `Idempotency-Key: <UUID>`. Create one key per student action, such as tapping Redeem or Confirm extension, and reuse it for every retry of that action. The key becomes the database request id and the resulting grant id. Without a valid key the response is `400 INVALID_REQUEST`, with nothing attempted.

- The same key with the same request returns the first receipt (`200`, the same `grant`) without redeeming or extending again. The same key with a different coupon code, or from another account or academy, answers `409 IDEMPOTENCY_CONFLICT`.
- A refusal stores no receipt or grant, although a coupon attempt still counts toward the attempt limit. After correcting a mistyped code, send it with a new key.
- After a timeout or a `5xx`, retry with the same key and body before showing an outcome. Never infer success or failure from a timeout. Then read the lesson again: `access`, `state` and `extension_available` reflect the result.

**Redeem a coupon.** `POST …/coupon-redemptions` with `{"code": "REG-AB7K-9M3R"}`. Lowercase, spaces, hyphens and the prefix are accepted, as on the web portal. Offer it for a lesson with a `coupon_type` that is locked for access, expired or revoked. The server checks whether a coupon was already redeemed. The response contains the new grant: its `id`, `issued_at`, and `expires_at` from the lesson's current default duration.

| Error | Meaning |
| --- | --- |
| `422 COUPON_UNAVAILABLE` | Unknown, revoked, already used or malformed code (`details.reason: format` when rejected before the server's code lookup). Nothing was consumed. |
| `422 COUPON_TYPE_MISMATCH` | The coupon belongs to another type or academic scope. |
| `409 COUPON_USED` | A coupon was already redeemed for this lesson, even if its access has since expired. Further access is through the extension or staff. |
| `409 PREREQUISITES_REQUIRED` | The lesson's unlock or submission requirements are unmet. The code is not consumed. |
| `429 THROTTLED` | Too many attempts, either from the database's ten-minute coupon attempt limit (`Retry-After: 600`) or from the per-user API quota. |

**Activate the extension.** `POST …/extension`, with no body, spends the academy's single 48-hour self-service extension for this academic year on this lesson. Offer it only when the lesson is `expired` and `extension_available` is true. Before confirmation, show an end time 48 hours from now. The receipt's `expires_at` is authoritative. `previous_expiry` is the expired access it follows.

| Error | Meaning |
| --- | --- |
| `409 EXTENSION_USED` | This academy's extension for the year was already used on any lesson. |
| `409 EXTENSION_NOT_ELIGIBLE` | `details.reason`: `active` (access has not expired), `never_granted` (no earlier access to extend) or `revoked`. |
| `409 PREREQUISITES_REQUIRED` | The lesson's current requirements are unmet. |

Extensions and coupons do not reopen assessments or unlock answer material.

## Other errors

- `404 NOT_FOUND`: the academy is not connected, or a path ID is malformed, or the lesson is invisible, upcoming or a draft. A valid but absent item on an accessible lesson returns `409 MATERIAL_UNAVAILABLE`. A locked lesson can return `403 LESSON_ACCESS_REQUIRED` before item lookup. Return to the lesson list.
- `403 LEARNING_UNAVAILABLE` with `details.reason: unavailable`: the database refused the student after the academy check, for example because access changed. Clear protected lesson data for that academy.
- `429 THROTTLED` (per-user API quota): wait `Retry-After`. Authorization uses the read quota. Progress, coupons and extensions use the write quota.
- `500 INTERNAL`: retry keyed operations with the same key, and checkpoints with the same sequence.

## Deployment and gaps

- Handlers: `src/modules/learning/playback.ts`. Shared commands: `src/modules/content/access/student.ts` and `src/modules/content/progress/student.ts`, which the cookie portal's server functions also use. Database: the existing `authorize_content_material`, `start_my_content_progress`, `save_my_content_progress`, `redeem_content_coupon` and `extend_my_content_access`. No migration is added.
- Signed Bunny Stream playback needs `BUNNY_STREAM_CDN_HOSTNAME` and `BUNNY_STREAM_TOKEN_KEY`. Documents and the duration backfill for older videos need the server's Supabase service credential and `BUNNY_STREAM_LIBRARY_ID`/`BUNNY_STREAM_API_KEY`. Without them the affected item answers `503` with `details.reason: provider`.
- Not included: the player's Next or auto-advance selection (use the lesson's `place.next` and reread its state before playing), downloads or offline media, DRM, watermarking and simultaneous-playback limits.
- Source contract only. Unit tests cover the handlers with mocked database and provider calls. No deployment, hosted service or device verification is claimed.
