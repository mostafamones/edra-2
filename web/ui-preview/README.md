# Local UI review

Check for a running UI preview (default `http://127.0.0.1:3101/`). Use it if available, or start it with `npm run ui:preview` in `web/`. Follow the [review and handoff rules](../docs/ui/verification.md#rendered-review). The UI Playwright configuration starts a preview only in CI.

This is a development-only Vite harness outside the application's routes. It renders the actual Coupons page and VersionHistory component. Vite replaces their action modules and auth context with synthetic fixtures; no database, real account, provider or credentials are needed. Writes return an explicit preview-only error. Nothing is added to the deployed app or its auth routing. Don't import these fixtures from application source.

View `curriculum` mounts the real staff content workspace (one program, nested sections; moves persist in memory until reload) and `lessons` mounts the real student My lessons tree at `/lessons`, where Show all and search drive the URL. Other server-function and server-only modules the pages import become stubs that refuse every write, like Start's client build.

View `concerns` mounts the real staff concerns panel and its launcher: a pinned staff room, an unread group chat with replies, reactions and receipts, a private chat and a settled concern. Reads go through a fake browser Supabase client (`supabase.ts`); sends and read receipts persist in memory until reload, and other writes are refused. View `exam` mounts the real student exam answering session over a fixture transport (`exam-api.ts`) with an excluded question, choices and written work; saves and submission persist in memory. State `offline` fails the exam's first save once so the retry is visible.

Use View, State and Theme to inspect the examples. In History, edit the title, open History, retry a failure and close it with Escape. The surrounding title field is a fixture, not a second content editor. The production History panel and its query-options factory are the real components.

- `npm run test:ui:unit`: targeted feature/cache tests.
- `npm run test:ui`: isolated browser interactions, axe, responsive bounds and review screenshots. Install Chromium with `npx playwright install chromium` first. Windows can instead set `EDRA_UI_BROWSER=msedge` to use installed Edge.
- Without a running preview: `NODE_ENV=development npx vite build --mode development --config ui-preview/vite.config.mts --outDir <dir>`, then `EDRA_UI_BUNDLE=<dir> npm run test:ui` serves that bundle through Playwright request interception. Development mode keeps the platform-origin fallbacks the dev server uses.
- `playwright-report/ui/` and `test-results/ui/`: reports, screenshots and failed traces. CI uploads these as `ui-review`.
- `EDRA_UI_VISUAL=1 npm run test:ui` (set the variable using your shell): opt-in screenshot comparisons. Establish reviewed baselines on the chosen OS/browser with Playwright's `--update-snapshots`; do not automatically update them in CI. No approved screenshot baselines accompany the first pilot.

The harness uses existing theme CSS but local Arial/monospace fallbacks rather than the application font assets. Screenshots establish composition and state behavior, not final branded typography. A live application/font review remains necessary before visual approval. Automated accessibility checks do not establish complete accessibility.

Vite and axe-core were already in the lockfile as transitive dependencies. They are now explicit dev dependencies at the same locked versions; no new transitive packages or protected primitives were added.

View `notes` exercises the staff academic note composer from a session, an attendance row and an assessment. Student lookups use an in-memory fixture. Saving validates the payload and emits a preview event only.
