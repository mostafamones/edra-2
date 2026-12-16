# Lesson access actions

Reusable components, state and client for a lesson page's access status and actions: coupon redemption, the annual 48-hour extension with its confirmation, unmet prerequisites, the spent extension, a never-granted lock and revoked access. The lesson page (milestone 13) renders them from its own lesson detail; the signed-in app supplies `ApiLessonAccessService` through the same page binding on Home and Lessons. Product rules come from the owner-approved student specification: `mobile/docs/student/states.md` (Expired explanation; Never granted, revoked or year closed; Registered before teaching starts; Academy suspension; recovery rules), `integration.md` (Units and media) and `gallery.md` (`expired.png`, `used.png`). That specification is not yet on this branch. Data comes only from the bearer contracts `web/docs/api/student-playback.md#coupons-and-the-annual-extension` and `student-lessons.md#lesson-detail` (with their OpenAPI files; source contracts, no deployment claimed). The player and watch tracking are separate.

## Client

`ApiLessonAccessService` (`src/api/lessonAccess.ts`) over the scoped bearer `ApiClient`:

| Action | Request |
| --- | --- |
| Redeem | `POST /api/v1/student/academies/{academyId}/lessons/{lessonId}/coupon-redemptions` with `{"code"}` and `Idempotency-Key` |
| Extend | `POST /api/v1/student/academies/{academyId}/lessons/{lessonId}/extension`, no body, with `Idempotency-Key` |

- The receipt is decoded strictly: `grant.id` must equal the key sent, the times must parse and `expires_at` must be after `issued_at`. Anything else is an unreadable answer, treated as outcome unknown.
- Failures map by status and stable code, never by message: `coupon_unavailable` (with `format`), `coupon_type_mismatch`, `coupon_used`, `prerequisites_required`, `extension_used`, `extension_not_eligible` (with `active`, `never_granted` or `revoked`), `learning_unavailable` (with its reason), `not_found`, `access_required`, `idempotency_conflict`, `rate_limited` (with `Retry-After`), `invalid`, `unauthenticated`, `student_required`, `cancelled` and `outcome_unknown`. `outcome_unknown` covers a lost response, a timeout, an unreadable or foreign receipt and every `5xx`: never shown as success or refusal.
- Malformed academy or lesson ids never reach the network. `401` refreshes once in the transport and replays the same key and body.

## Offers

`accessOffer(input)` (`src/features/lessons/access/accessModel.ts`) derives what to show only from the lesson detail, mapped by the page into `LessonAccessInput` (academy id, name, access and optional year label; lesson id, title, `state`, `lock_reason`, `access`, `coupon_type`, `extension_available`, `prerequisites_met` and `prerequisites`).

| Lesson | Offer | Shown |
| --- | --- | --- |
| Academy not `active` (suspended, not started, no open year) | `academy` | Nothing; the page shows the academy state. No coupon or extension before teaching starts or during suspension |
| Active, upcoming, or `locked` + `lesson_order` | `none` | Nothing |
| `locked` + `access`, requirements met, `coupon_type` set | `coupon` | **Lesson locked** and **Redeem coupon** |
| `locked` + `access`, no `coupon_type` | `locked` | **Lesson locked** |
| `locked` or `expired`, `prerequisites_met: false` | `prerequisites` | The lock or the expiry, then **Complete first** with each unmet lesson or assessment and its lesson. No action bypasses them |
| `expired`, extension unused, requirements met | `extension` | **Lesson access expired** with the expiry, and **Extend by 48 hours** |
| `expired`, extension used | `extension_used` | The expiry and `You've used your 48-hour extension at <academy> this year. Contact the academy for more time.` |
| `revoked` | `revoked` | **Lesson access removed** and `Contact <academy> for access.` No extension |

Times are in the academy's time zone (Africa/Cairo) in the device locale. A lesson locked for access, expired or revoked can also offer a coupon when it has a coupon type and the prerequisites are met. The server checks prior redemption. While either action is unconfirmed, only that action can be retried. A later suspension or loss of eligibility cancels an outstanding confirmation and clears stale success feedback.

## Confirmation and redemption

- **Extension**: the sheet **Use your 48-hour extension?** shows the lesson, `This is your only extension at <academy> for <year>. It starts now. Assignment deadlines stay the same.` and **Access until** 48 hours from now. The estimate updates each minute until submission and stays fixed during retries. **Use extension** sends; **Cancel** closes. The receipt's `expires_at` is authoritative and replaces the estimate.
- **Coupon**: the sheet **Redeem coupon** has a `<coupon type> coupon code` field (characters, no autocorrect). The client trims and uppercases, and rejects only an empty entry, characters other than letters, digits, spaces and hyphens, or fewer than 8 or more than 12 code characters; the server decides everything else without consuming a code. A refused code shows on the field.
- **Success**: the sheet closes and `Access until <expiry>` shows from the receipt; the page rereads the lesson (`onGranted`).

## Lost responses and retries

`LessonAccessFlow` (`src/features/lessons/access/accessFlow.ts`) owns one key per student action:

- The key and body stay with the pending action until a receipt or a definitive refusal: across **Try again**, dismissing and reopening the sheet, and repeated taps (ignored while one request is in flight; the sheet can't be dismissed while sending). The server returns the first receipt for a replay, so nothing is redeemed or extended twice.
- **Unconfirmed** (`outcome_unknown`): `Couldn't confirm your coupon` or `Couldn't confirm your extension` with **Try again**, which replays the same key and body. An unconfirmed code is locked until confirmed. The page is asked to reread (`onReread("verify")`); if the reread no longer offers the action (it applied, or access changed), the key is dropped and the sheet closes.
- **Refusal**: nothing was applied; the next attempt uses a new key. A changed code is a new action. `429` disables the action until `Retry-After` passes. Refusals that contradict the lesson on screen (already used, prerequisites, not eligible, conflict) ask for a reread (`changed`); a lost lesson or academy (`404`, `LEARNING_UNAVAILABLE`) closes the sheet and asks for a reread (`unavailable`), whose own refusal the page handles.
- **Ownership**: the flow is bound to the account scope and the mounted page. An ended account, a closed page or another lesson supersedes the request; late answers commit nothing. Keys are in memory only: after an app restart the reread lesson shows whether the action applied and no longer offers it if so.

## Integration

```tsx
<LessonAccess
  key={`${scope.userId}|${academyId}|${lessonId}`}
  input={toAccessInput(detail, academy)}   // LessonAccessInput from the lesson detail and the shared academy context
  service={new ApiLessonAccessService(api)} // create once beside the lessons service
  scope={context.scope}
  onGranted={() => reread()}
  onReread={(cause) => reread()}           // on `unavailable`, the reread's 404/403 returns or clears as usual
  onOpenPrerequisite={(item) => openLesson({ academyId, lessonId: item.lessonId, title: item.lessonTitle })}
/>
```

- `LessonAccess` composes `useLessonAccessFlow` and `LessonAccessPanel`; pages that need the state elsewhere can use the hook and panel directly, or the `ExtensionSheet` and `CouponSheet` with their own trigger. Everything is exported from `src/features/lessons/access/`.
- Pass `yearLabel` (`yearSpan(startYear)`) when the academy year is known; otherwise the terms read "this year".
- The component renders nothing for active access, so the page can always mount it under the lesson title. Assessments and their deadlines stay independent of these actions.

## Development preview

**Lesson access preview** in the developer hub lists `PREVIEW_ACCESS` scenarios (`src/dev/samples.ts`) on a stand-in lesson page over `PreviewLessonAccessService` (`src/dev/previewLessonAccess.ts`), with a preview account scope: confirm the extension; extension response lost, then replayed; extension already used; expired with requirements unmet; redeem a coupon; coupon response lost, then replayed; coupon attempts throttled (10 seconds); locked with requirements unmet; locked without a coupon type; revoked. The preview keeps receipts per key, one coupon per lesson and one extension per year, and rereads the lesson after every outcome; in the lost scenarios the first reread is stale, as if offline, so **Try again** shows the stored receipt. Only `PRV-AB7K-9M3R` (shown on the page) redeems. Nothing contacts a service. `npm run export:verify` fails if a scenario label, preview text or the preview name ships.

## Verification

`npm test` covers the client (paths, the key header, the code-only body and no body for the extension, strict receipts tied to the key, outcome unknown for lost, unreadable and `5xx` answers, every refusal code with its details, one refresh on 401 with the same key, malformed ids, ended accounts), the offers for every state and academy access, code normalization, the 48-hour end time and Africa/Cairo formatting, and `LessonAccessFlow` (confirmation before sending, single flight, same-key replay after loss, dismissal and reopening, reread resolution, new keys after refusals and changed codes, locked unconfirmed codes, throttling, prerequisites, late answers after sign-out or page close, lesson changes) and the preview's replay. Static checks don't cover the rendered sheets on devices: native sheets with the keyboard on iOS and Android, Dynamic Type, VoiceOver and TalkBack, narrow screens and both appearances. Verify these on devices, and the contract against a deployed API.
