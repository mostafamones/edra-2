# Account

The signed-in staff member's own settings, pushed after Settings on the same tab stack (`Shell.accountPath`). Ported from the student app's account and settings screens.

| Part | Source | Notes |
| --- | --- | --- |
| Settings › Account rows | `GET /api/v1/account` (`AccountModel`, account-level) | Shown once the account loads; an uncoded 404 (older server) leaves them out. Loads on mount and on foreground |
| Edit profile | `PATCH /api/v1/account`, `POST`/`DELETE /api/v1/account/avatar` | Full and display name; picture chosen from the library, cropped to a 512 px square JPEG (`AvatarCropModal`, `expo-image-manipulator`), sent with `expected` = current `avatar_version`. A 409 applies the server's current picture. Saving reloads `shell.profile` so Settings and the top bars update |
| Phone number | `GET`/`POST /api/v1/account/contacts` (`purpose: login_phone`) | Code to the current number, then to the new one, then Save; resend cooldown from `retry_at`; a pending change resumes |
| Time format | `PATCH /api/v1/account/preferences` | Action sheet; applied at once, rolled back on refusal. `clockOptions()` gives the matching `Intl` options; existing time labels don't read it yet |
| Notifications | preferences `push_messages`, `push_mentions`, `push_added` | Switches save optimistically and roll back only their own fields. Permission is asked only here |
| Delete account | `POST /api/v1/account/deletion` | Typed phrase “delete my account”, checked again by the server. The server erases the account, its push devices and sessions; success signs out locally (`Shell.accountDeleted`). Owners see the server's refusal |

## Push

- `expo-notifications` (58.1.12, plugin in `app.config.ts`) needs a new development build. `pushNative.ts` requires it lazily and only when its native modules are present, so older builds show "Update Edra to get notifications" and register nothing.
- `PushDevices` registers this device (`POST /api/v1/account/push-devices`, APNs/FCM token, a device id kept in SecureStore) while permission is granted and a category is on, removes it when either stops, and removes it before sign-out (bounded to 2.5 s). Android FCM tokens need `EDRA_STAFF_GOOGLE_SERVICES_FILE` at build time.
- A tapped push with `concern_id` and `academy_id` opens that concern on the Concerns tab, switching the academy first (through the unsaved-marks guard) when needed.

## Checks

`node --test src/features/account/*.test.ts`. Picker, crop, uploads, permission prompts and push delivery need device validation on a new development build.
