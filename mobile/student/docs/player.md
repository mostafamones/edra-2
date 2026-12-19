# Lesson player and watch tracking

The lesson player plays one lesson video (an `explanation` or `answer` item), keeps the student's place and reports watched ranges so the server can grant watch credit. It is a standalone, reusable screen body. The milestone 13 lesson page opens it and owns the lesson data, the Lesson and Resources lists, and the decision about which item comes next. Product rules come from the owner-approved student specification: `mobile/docs/student/screens.md` (App shell focused flows, and Lessons and player), `states.md` (expired, revoked and removed access, and recovery) and `integration.md` (units and media, native capabilities), with `player.png`. That specification is not yet on this branch. Data comes only from the bearer playback contract: `web/docs/api/student-playback.md` and `student-playback.openapi.yaml` at `6ef396e7`. This is a source contract; no deployment is claimed. Coupons and the annual extension use the same contract but are separate work and are not wrapped here.

## Wiring

| Piece | Where | Use |
| --- | --- | --- |
| `PlayerRoute<T>` | `src/features/player/PlayerRoute.tsx` | Optional route wrapper. Both lesson stacks use `LessonMedia` to present `LessonPlayer` in a full-screen modal without passing credentials or callbacks through navigation. It binds to the account signed in when it opened, calls `onClose` when that account ends or no playback service exists, and supplies the service, YouTube origin and account preferences from `AppServices.playback`. |
| `LessonPlayer<T>` | `src/features/player/LessonPlayer.tsx` | The same player with explicit `service`, `scope`, `preferences` and `youtubeOrigin` (used by the development preview and by tests). |
| `AppServices.playback` | `src/services.tsx` | `{ service: ApiPlaybackService, youtubeOrigin }` over the scoped bearer client. `null` until public configuration exists. |
| `playbackPreferencesFor(scope)` | `src/features/player/preferences.ts` | One `PlaybackPreferences` per signed-in account: auto-advance (on by default) and speed. Shared with Settings later. Memory only for now. |

Props (all typed, no credentials):

| Prop | Meaning |
| --- | --- |
| `item` | `{ academyId, lessonId, itemId, title }` from the lesson detail. A new item is a new playback because the component is keyed by account, academy, lesson and item. |
| `title`, `subtitle` | The lesson title under the video, and the owner's line, e.g. `Lesson 4 of 8 · 1 of 4 activities complete`. |
| `academyName` | Used in the suspension message. |
| `resumeHint` | The lesson detail's `progress.position_seconds`. Used only until the progress session answers. |
| `previous`, `next` | `PlayerNeighbor<T>`: `{ target: T, title, kind: "video" \| "other", eligible, lesson? }`. The owner builds these from the lesson detail it has just read. `lesson: true` labels the button **Next lesson**. An ineligible Next shows a lock. |
| `onNavigate(target, reason)` | `reason` is `previous`, `next` or `auto`. Pending progress is saved first, bounded to three seconds. It isn't called when the server refuses during that save, when the player has closed (unmounted), or for a second tap within a second of a granted one. Read the lesson again before playing the target. |
| `onProgress(progress)` | After every acknowledged checkpoint: `{ itemId, watchedSeconds, durationSeconds, positionSeconds, completed }`. `completed` is the server's 90% unique-watch result. |
| `onRefused(refusal)` | The server stopped playback. Read the lesson again for its state, blocker and access. `not_found` returns to the list. `learning_unavailable` clears that academy's protected data. |
| `onDocument()` | The item authorized as a document (answer material can be a document). Open it in the document viewer, which authorizes again. The player discards the link immediately. |
| `children` | The lesson's own content below the player (Lesson and Resources). |

**Auto-advance.** `autoAdvanceTarget(next, autoAdvance)` (`neighbors.ts`) allows only an `eligible` `video` neighbor while auto-advance is on. When a video ends, the player first saves the final checkpoint (bounded to five seconds) so the server's completion can unlock the next required lesson. If the save was refused, or the player closed or loaded other media meanwhile, nothing is offered. Otherwise it shows **Up next** with a five-second countdown, **Cancel** and **Play now**, and the countdown ends when playback is no longer ready. The app checks eligibility again after saving, authorizes the next video and starts it at its own saved position. Manual navigation opens paused. Backgrounding cancels the countdown. Native end events before the current source has played cannot start a countdown or overwrite its resume point. It never starts an assessment or selects an answer. The owner decides eligibility, and a full progress bar never grants it.

## Playback

1. On open, the player sends `POST …/items/{itemId}/authorization` first. Only a playable `stream` or `youtube` video then opens `POST …/progress-sessions`, so a refusal, placeholder or document never opens a session or moves the saved resume position.
2. `stream` (signed HLS) plays in `expo-video` (AVPlayer on iOS, Media3 on Android). The `thumbnail_url` provides a poster for a video starting at zero. `youtube` plays in the official IFrame player (see below). `placeholder` shows **This video isn't ready yet.** with **Try again**, without retrying in a loop. `document` calls `onDocument`.
3. The player starts at the session's saved `position_seconds`. If the session is temporarily unavailable, it uses `resumeHint`. A position within three seconds of the end starts over.
4. Controls match `player.png`: a seek bar (tap or drag; with a screen reader, an adjustable control that moves ten seconds and reads the position and duration), play/pause, back and forward ten seconds, `position / duration`, speed (cycles 1×, 1.25×, 1.5×, 1.75×, 2×, 0.75× and is kept in the account's preferences) and native fullscreen with platform controls. The player draws its own controls inline. YouTube uses YouTube's own controls and fullscreen.
5. There is no background playback, Picture in Picture, Now Playing notification or external playback. The app config sets `expo-video` with `supportsBackgroundPlayback: false` and `supportsPictureInPicture: false`, and `prebuild:verify` checks for no iOS audio background mode, no Android PiP activity and no media playback service. Moving to the background pauses playback and saves a checkpoint.

**Renewal.** Credentials are renewed 60 seconds before `expires_at`, between 5 seconds and 14 minutes after receipt. Every renewal is a full server recheck. A renewed stream URL swaps in at the current position on the next pause or player error, so playback isn't interrupted. A changed source swaps in immediately. When a renewal can't move `expires_at` later (it is capped at the end of the student's access), the player keeps the current source without reloading it and doesn't renew early again. A player error re-authorizes and resumes at the current position, with autoplay if it was playing. One native failure reported twice (a status change and the failed load) counts once, and a replaced source's late errors or readiness are ignored. After two failed recoveries without five seconds of further playback, **Playback stopped.** shows with **Try again**. A transient renewal failure retries after 5, 10 and then 30 seconds while playback continues and the credentials still work.

**Hard expiry.** When the latest credentials reach `expires_at` (at least 5 seconds after receipt), the native player is stopped and unmounted, also while paused, and the item is authorized again at the same position. A refusal stops playback as below, and a transient failure shows **Try again**. Returning from the background does the same at once if the credentials lapsed while timers were suspended. Renewed credentials waiting for a pause are never swapped in after they expire.

**Refusal.** `403 LESSON_ACCESS_REQUIRED`, `409 LESSON_ORDER_REQUIRED`, `409 MATERIAL_UNAVAILABLE`, `403 LEARNING_UNAVAILABLE`, `404`, `401` and `403 STUDENT_ACCOUNT_REQUIRED` from any call, including renewals and checkpoints, stop playback immediately. The native player is unmounted, credentials and unsaved ranges are discarded, timers stop and `onRefused` fires. The frame shows the status only: **Your access to this lesson has ended.**, **Watch the earlier lesson first.**, **This video isn't available right now.**, **This lesson is no longer available.**, the academy access states (**Online access suspended** and `Contact <academy> to restore access.`, **Classes haven’t started yet**, **No open academic year**) or **Lessons aren't available right now.** It never shows staff reasons.

**Transient failures.** `503` with `details.reason: provider`, other `503`/`5xx`, `429` and no response keep the place and show **Try again**.

## Watch tracking

Watch credit is server-side: the server unions reported ranges into unique coverage and marks an explanation watched at 90%. The client only reports media seconds it actually saw play.

- **Ranges** (`WatchTracker`, `watchTracker.ts`). Each 0.5-second time sample extends the open range only when playback was running at both ends and the position moved forward by no more than `max(rate) × elapsed × 1.25 + 1.5 s`. Any other movement (a seek from the seek bar, the ten-second buttons, native fullscreen or YouTube controls, a backward jump or an unexplained jump) starts a new range at the new position. Pauses, buffering and stalls add nothing. App-issued seeks never bridge, even when small. After the player resumes at a saved position or seeks, a sample nearer the old position than the target (the native player's pre-seek state, such as a paused `0` at startup) is ignored, so it neither moves the resume position nor counts. If the player keeps playing from the old position for five seconds, the seek didn't happen and those samples are accepted. YouTube samples use the speed the YouTube player reports. Ranges are merged, clamped to the duration, rounded to milliseconds and limited to 100 per checkpoint.
- **Checkpoints** (`CheckpointQueue`, `checkpointQueue.ts`). A checkpoint is sent about every five seconds of playback and on pause, background, ending, navigation and closing. `sequence` starts at 1 per session and increases by one per new checkpoint, with one in flight at a time. A checkpoint without an acknowledgement (timeout, lost response, `429`, `5xx`) is resent with the identical sequence and body after 2, 5, 10 and then 30 seconds, or after `Retry-After`. Ranges played meanwhile wait for the next sequence, so a sequence is never reused for different ranges. `400` drops that checkpoint and spends its sequence. A position-only checkpoint saves the resume point after a seek of at least a second. Success is shown only from the server's receipt.
- **Session recovery.** `PROGRESS_UNAVAILABLE` `session` opens a new session that carries the unacknowledged ranges. `content_changed` stops and unmounts the old media at once, drops its ranges, progress and resume position, then authorizes again and opens a new session that starts at that session's position. `duration` continues untracked. If opening a session fails transiently, the player still plays, keeps collecting ranges and retries opening after 5, 10 and then 30 seconds.
- **Untracked.** `tracked: false` (YouTube with an unknown duration) plays without checkpoints and shows **Not counted toward progress**. It earns no credit and never holds up later lessons.

## YouTube embed

`youtubeEmbed.ts` builds a local page that loads the official IFrame Player API with the privacy-enhanced host `youtube-nocookie.com`. The page interpolates only the validated 11-character id, a whole-second start and the validated HTTPS student origin, which is also the WebView base URL and the player's `origin`, so YouTube receives a referrer. A content security policy limits scripts, frames and images to YouTube. The WebView (`react-native-webview` 14.0.1) runs incognito with no third-party or shared cookies, no file access, no new windows, no link previews and no PiP or AirPlay. Navigation is limited to the local page in the top frame and YouTube's embed hosts in the player frame, so the YouTube logo, Watch on YouTube and end-screen links are blocked rather than opened. Page messages are parsed strictly. The app sends only four commands (play, pause, seek, rate) as JSON literals.

## Session and safety

- Bound to the opening account's `AccountScope`. When it ends (sign-out, rejected session, another account), the player discards credentials, ranges and receipts and sends nothing more. `PlayerRoute` also closes. A late response for an ended account or a superseded load commits nothing.
- Leaving the player sends one bounded save (up to 10 seconds) with the account scope only, so closing the screen doesn't cancel it, then stops. Ranges played after a checkpoint still in flight are kept for the next one until that save settles. The account ending stops that save. Authorization and session reads are cancelled on close.
- Credentials (signed URLs) live only in memory inside the player. They are never stored, logged, put in route params or passed to the owner. Material decoding is strict: another item id, a non-HTTPS URL, an unknown source or an invalid YouTube id makes the response unreadable.

## Development preview

**Player preview** in the developer hub lists `PREVIEW_PLAYER` scenarios (`src/dev/samples.ts`). Each runs the production `LessonPlayer` over `PreviewPlaybackService` (`src/dev/previewPlayback.ts`) with a preview account scope, three preview videos (Previous, Next, Next lesson and auto-advance) and the service's request log below. Scenarios: a tracked stream resuming at 1:30, tracked YouTube, untracked YouTube, a placeholder, 75-second credentials that renew after 15 seconds, access ending at the first renewal, an earlier lesson required, a suspended academy, a provider failure once, checkpoints losing every other response (the log shows the identical resend and `already applied`), a session lost once (reopened with the same ranges), near the end with auto-advance, and the account ending after 10 seconds. The preview service applies the server's sequence rule and unique coverage, so the log shows what would count. The media is public sample content (a Mux test HLS stream and a Blender Foundation YouTube video, CC BY 3.0). The preview contacts those hosts but never an Edra service. `npm run export:verify` fails if a scenario label, a preview title, a sample media URL or the preview name ships, and it requires the playback transport paths.

## Native build requirements

- New pinned native dependencies (`npx expo install`-compatible SDK 58 versions): `expo-video` 58.0.14 (with its config plugin) and `react-native-webview` 14.0.1. Rebuild the development client (`npm run prebuild` then `npm run ios` or `npm run android`) and record the new fingerprint with `npm run native:save`. An older client lacks both native modules.
- No new permissions or usage descriptions. iOS keeps an empty `UIBackgroundModes`. Android adds no PiP activity or playback service.

## Verification

`npm test` covers:

- **Client:** paths, no body or Idempotency-Key on authorization and sessions, the exact checkpoint body, strict decoding of every material kind and session shape, local refusal of invalid checkpoints and ids, failure mapping by status and code, one refresh on `401` with the same checkpoint body, and ended accounts.
- **Range tracker:** continuous play, pauses, buffering, explicit and implied seeks, speed, JS pauses and bursts, clamping and the 100-range limit.
- **Checkpoint queue:** sequences, identical resends after lost responses, `Retry-After`, `400`, session loss, replacement and refusal, position-only saves and bounded drain.
- **Player model:** resume, near-end restart, stale startup and seek samples, YouTube's reported speed, capped and hard expiry (also after the background), expired pending credentials, duplicate and stale native failures, authorization before the session, saving after close with a checkpoint in flight, navigation guards (refusal during the save, closed, double tap), auto-advance after a refused final save, five-second checkpoints without seeks, untracked and duration-less playback, background session retry, placeholder and document without loops, refusals at open, renewal and refusal, retry on request, swap while paused versus playing, transient renewal backoff, error recovery limits, session reopen, content replacement, ending with completion, background and foreground, account end, late answers, bounded close, speed, preferences, auto-advance eligibility, copy, and the YouTube page, messages and navigation policy.

`npm run check` (with `EXPORT_FLAGS=--no-bytecode` on arm64 Linux) and `npm run prebuild:verify` pass. Static checks don't cover the rendered player on devices. Verify on iOS and Android devices:

- HLS playback of a signed Mux URL;
- renewal swap at the position, and an expired URL mid-play;
- native fullscreen and rotation (the app is portrait-only, and AVPlayerViewController and the Media3 fullscreen activity handle rotation);
- whether Android pauses JS during fullscreen (time samples are paused or delivered in a burst; both are handled within the tolerance above);
- the YouTube embed's referrer acceptance, autoplay and the navigation block on each platform;
- seek bar dragging and VoiceOver and TalkBack adjustment, Dynamic Type, both appearances and narrow screens;
- background pause, and checkpoints against a deployed playback API.

## Limitations

- The `storyboard_url` seek preview (WebVTT thumbnails) isn't drawn yet. Seeking shows the position only.
- Preferences are memory-only per account until Settings owns persistence.
- On Android fullscreen, if the JS thread is paused and the student seeks forward and then keeps watching, the jump is credited only when the elapsed wall time could explain it. This bounds any over-report to time that actually passed with the player open. It is a heuristic, not proof of viewing.
- YouTube positions and speed come from the player API every 0.5 seconds. YouTube controls the speed menu, and the app sets only the preference at start.
