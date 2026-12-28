# App composition

`EdraApp` is the instructor app below the foundation's providers: `AccessRoot` (setup, restore, sign-in), then one signed-in shell per account scope. Port of the SwiftUI `RootView`, `SignedInRoot` and `ShellView`.

| File | Owns |
| --- | --- |
| `EdraApp.tsx` | Entry component: platform access, the `ApiClient`, the shell view (pages, five tabs, Home with Settings and conversations, start picker, switch guard, foreground revalidation) |
| `shell.ts` | `Shell`: one account scope's models (including Home's overview and chats reads), selected tab, Home/Teaching/Assessments histories, academy-change resets, the unsaved-marks switch guard |
| `contract.ts` | What the foundation injects: `AppChrome`, `AppServices`, `EdraAppProps` |
| `screens.ts` | The deferred destination screens (`lazyScreen` over `import()`), loaded on first use |
| `deferred.ts`, `lazyScreen.tsx` | The retryable module loader, tab opening and the deferred screen component |
| `warmup.ts` | First reads for shell-owned data (lesson catalog, concerns inbox) whose screens have not loaded |

## Behavior kept from the SwiftUI shell

- `createPlatformAccess()` runs once per process. One `ApiClient` is created per mounted authority and shared by every account scope, so forced refreshes are shared.
- Each account scope builds new `AcademiesController`, `LiveSessionsModel`, `SchedulesModel`, `TimetableModel`, `StartSessionModel` and `AssignmentsModel`. Their callbacks are bound to that scope: a 401 calls `auth.signOutFrom(scope)`; a 403 reloads the academies. Settings' Sign out calls `auth.signOut()`.
- The academies load when the shell mounts. Every academy context change, including losing access, selects Home, closes Home conversations (Settings stays), clears the Teaching history, resets the start flow, closes the assessment workspace and loads live sessions, schedules, the timetable, assignments, the Home overview and chats for the new context. Settings is account-level and stays open. Reselecting the current academy changes nothing.
- Teaching and Assessments keep separate histories. Popping Teaching back to its root reloads the live list and timetable. An acknowledged start from the picker or the agenda selects Teaching and replaces its history with the server's session.
- When the app becomes active (`AppState`), access is revalidated, then live sessions, the Home overview and chats reload if the academy is unchanged.
- Choosing another academy with an unsaved marking draft shows "Save marks before switching academy?" with Save, Discard and Keep editing. Save switches only after an acknowledged save. No action runs if the academy or draft changed while the dialog was open. A dismissal leaves no pending switch.
- The page header and its academy name, or the Loading academies, Couldn't load academies and No staff access states. The Start session glass button matches `ShellView`.
- Late-after minutes are stored per academy through `services.lateDeadlines(academyId)`.
- Academic notes (`features/notes/README.md`): one full-screen composer cover per academy selection, opened through `openNote(seed)` from student profiles and rows, session menus, exam and lesson student routes; the marking sheet presents its own cover from the sheet. A second note or the announcements cover never presents over an open one, and an academy change closes it.

## React Native shell (supersedes the SwiftUI Academy tab for this app)

The owner directed a five-tab shell: Home (initial, replacing Overview), Teaching (replacing Sessions), Assessments, Students and Concerns. The SwiftUI app keeps its Academy tab as the reference. Learning is not built yet; Assessments keeps working until it is.

- Home: see `features/home/README.md`. Its header holds the academy picker (through `chooseAcademy` and the switch guard) and the account picture from `GET /api/v1/me`, which opens Settings in Home's stack; the picture stays without an academy so Sign out is always reachable. A chat opens its conversation in Home's stack. A live session or Finalize attendance task selects Teaching with only that session open; an assignment task opens its workspace on Assessments (`Shell.assignment`).
- Teaching: see `features/teaching/README.md`. Its large title keeps the academy name and the Start session glass button (the searchable picker); session screens, roster, scanner and finalization are pushed on its stack as before.
- Settings shows the same name and picture (read-only) and Sign out, and is reachable with zero academies.
- Students and Concerns show "Coming soon".
- The five main tabs are icon-only; each keeps its title as the accessibility name. The workspace tabs keep their labels.

## Foundation integration (not changed here)

```tsx
// App.tsx, inside SafeAreaProvider / theme / StatusBar.
<EdraApp chrome={appChrome} sessions={sessionsPlatform} assessments={assessmentPlatform}
  services={{ fetch, newId: randomUUID, lateDeadlines, feedback }} />
```

- `chrome.Tabs`: native tabs (`react-native-screens` Tabs). Mount `tabs[i].content` the first time that tab is selected, then keep it mounted (`openedTabs` in `deferred.ts`).
- `chrome.Stack`: a controlled native stack per tab (`ScreenStack`/`ScreenStackItem`). `root` hides the bar. Pushed routes set their own header through `SessionsPlatform.Header`. Report a user pop with `onPop(remainingRouteCount)`.
- `chrome.PageHeader`: the existing `chrome/PageHeader`. The Start session button uses `SessionsPlatform.GlassButton`.
- `services.newId`: an RFC 4122 v4 UUID source, for example `expo-crypto` `randomUUID` (`npx expo install expo-crypto`). Hermes may not provide `crypto.randomUUID`, which the sessions models use by default.
- `services.lateDeadlines`: synchronous app-private storage. To keep values from the SwiftUI app, read `lateAfterMinutes.<sessionId>` from `UserDefaults` on iOS. Session ids are UUIDs, so per-academy keys do not collide.
- Dependencies from `features/access/README.md` still apply: `@supabase/supabase-js`, `react-native-url-polyfill` and `expo-secure-store`.

## Deferred destinations

Home is the initial page, so launch initializes only the shell, Home, sign-in and the always-present sheets (start session, note composer). Teaching, Learning, Students, Concerns, the session and assessment screens, announcements, conversations and the account pages load through `screens.ts` when first rendered:

- A shell tab's content mounts when the tab is first selected and stays mounted afterwards. Hidden tabs that were opened keep their state as before.
- Each deferred screen is `lazyScreen(loader, pick)`. Once its module is loaded it renders synchronously. While loading it leaves the page empty (the screen draws its own data skeleton when it mounts). If the load fails it shows "Couldn't open this page" with Retry, which imports again. Title-row buttons (`inline`) draw nothing until ready.
- Route tables stay eager: `learningRouteOptions` and `concernRouteOptions` give the stack options (guarded, modal, overlay header) before a route's code loads, and the route's element is the deferred `LearningRouteScreen` / `ConcernRouteScreen`.
- Models, navigators and data prefetch stay with the shell and never import screens. Once Home is idle, `warmUnread` starts the first read of the lesson catalog and the concerns inbox, as when every tab mounted at launch. The Students directory belongs to `StudentsScreen` and loads when Students is first opened.
- Metro limitation: native builds ship one bundle, so a release build still contains (and Hermes still maps) every screen. `import()` defers module evaluation, not download. In development, Metro's lazy bundling fetches a deferred screen from the dev server on first use.
- `lazyBoundaries.test.ts` walks the static import graph from `App.tsx`, including `.ios`/`.android` variants, and fails if any `import()` target of `screens.ts` is reachable statically. Import a deferred screen only through `screens.ts`; a type-only import is fine.

## Checks

`node --test src/app/*.test.ts` covers the shell over the real controllers and `ApiClient` with a routed fake fetch: Home as the initial tab, selection on mount, academy-change resets (including Home reads and conversations), independent histories, Home session/assignment navigation, Settings and zero-academy sign-out, start navigation, 401/403 handling, foreground revalidation, the switch guard, per-academy late deadlines and scope ownership. Native tabs, stacks, VoiceOver, TalkBack and devices are untested until the foundation supplies `AppChrome`.
