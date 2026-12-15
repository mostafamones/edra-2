# Routing

Source-checked against src/lib/routing/index.ts, src/router.tsx and src/routes files. Local verification includes typecheck, lint, unit tests, production build/workerd and anonymous browser checks; see [migration verification](framework-migration.md). Authenticated routing and deployed HTTPS/cookie behavior remain unverified.

## Lesson curriculum cutover contract

The student host lists the curriculum at `/lessons`. The shared list carries the academy filter and Show all state. Lesson details stay in their academy at `/<slug>/lessons/<lessonId>`. The staff tree and editor retain `/<slug>/content` and `/<slug>/content/<lessonId>`. Replace Discover, My courses and Unit detail routes at cutover.

Map the publishable Unit identity to Lesson throughout: `unit_id` becomes `lesson_id`, `unitId` becomes `lessonId`, and taught-unit references become taught-lesson references. Keep the original IDs. Release, Session, program, independent lesson type and coupon type keep their meanings. Historical serialized evidence is interpreted on read through the Lesson contract. Applied migrations stay immutable.

The program owns mixed sibling order and one placement per lesson. A curriculum mutation identifies the affected program, expected revision, moving item, destination parent and insertion point. On conflict, reload authoritative order. The student read owns eligibility and returns ordered visible lesson rows, ancestor section IDs and paths, and permitted actions. Upcoming rows carry public metadata only. Staff reads own private planning and draft status. The publication domain owns candidate readiness and scheduler authority. Playback authorization owns the required-order check.

## Origins and public paths

One TanStack Start application is intended to serve marketing, staff and student hosts. Configure VITE_EDRA_MARKETING_ORIGIN, VITE_EDRA_APP_ORIGIN and VITE_EDRA_LEARN_ORIGIN with matching EDRA_* server values. Production requires three distinct explicit HTTPS origins; server/browser values must agree.

Localhost and its subdomains are treated as potentially trustworthy by supporting browsers, enabling secure-context APIs over HTTP without TLS certificates. Use `http://app.edra.localhost:3000` and `http://learn.edra.localhost:3000` (marketing: `http://edra.localhost:3000`). This does not provide actual HTTPS transport.

Development accepts ports 3000–3004 on edra.localhost, app.edra.localhost and learn.edra.localhost. `npm run dev` selects the first free port and aligns local platform origins; use `npm run dev -- --port 3002` to choose explicitly. Run instances in separate worktrees. Local login cookies use `Domain=edra.localhost`, sharing sessions across app, learn, marketing and development ports. Production keeps exact configured origins. VITE_EDRA_COOKIE_DOMAIN defines the trusted parent-cookie domain. Keep public/server values aligned and rebuild when public values change. The routing authority in `src/lib/routing` rejects unknown hosts; `src/router.tsx` installs bidirectional host rewrites between public URLs and internal `/app`, `/learn` and `/learn/academy` namespaces. Local real-router tests and anonymous HTTP/browser checks cover rewrites, query/hash/encoding preservation, legacy redirects and client navigation/Back. Signed-in continuations on all three hosts remain a hosted/controlled-account check.

| Surface | Public path | Source namespace |
|---|---|---|
| Marketing | / on marketing host | src/routes/index.tsx |
| Staff entry | / on staff host | src/routes/app/index.tsx |
| Academy staff | /<slug> | src/routes/app/$academySlug/ |
| Students/imports, groups, schedules | /<slug>/students, /groups, /schedules and their concrete subroutes | Same feature folders under the academy |
| Assessments | /<slug>/assessments | One staff list of assignments and exams (src/routes/app/$academySlug/assessments/); list state in `type`, `q`, `audience`, `level`, `track`, `groupId`, `statuses`, `sort`, `group`, `page`; always the active academic year |
| Assignments, exams | /<slug>/assignments, /exams and their /new, /<id>, /<id>/edit | Concrete type routes. The bare lists redirect to /<slug>/assessments?type=assignment or exam. Retired /<slug>/quizzes links: the list and /new redirect to the exam equivalents; /<id> and /<id>/edit open the recorded converted exam, otherwise not found |
| Staff content | /<slug>/content, /content/<id> | Program curriculum tree and Lesson editor |
| Sessions/attendance | /<slug>/attendance, /new, /<id> | Concrete attendance routes; legacy detail suffix redirects |
| Announcements | /<slug>/announcements | Sent, Drafts and Received views (header switch) with search; `?id=` opens one announcement; `?compose=1&session=<id>` or `?compose=1&schedule=<id>&date=YYYY-MM-DD&time=HH:mm` opens the composer for that class (both removed after use) |
| Academy settings | /<slug>/manage/academy (Profile), /manage/academy/structure, /manage/team, /manage/ownership (Owner only), /manage/enrollment (Students page: enrollment, booking-form settings and student codes), /manage/bookings (Registrations), /manage/access (Coupons), /manage/notifications (Parent notifications), /manage/messages (Message log), /manage/integrations | Each is a settings-sidebar entry; The sidebar groups are Academy, Operations (Students, Registrations, Coupons, Parent notifications), Communication, Connections and Personal. Registrations shows a count and is disabled when the booking form is closed and there are none. There is no General tab bar. /manage opens Profile. /manage/academy/enrollment redirects to /manage/enrollment keeping its query string; legacy /settings/* redirects are unchanged. Parent notifications (managers) shows that WhatsApp updates are always on and whether delivery is configured; Message log lists parent message delivery. Integrations is a "Coming soon" placeholder |
| Personal settings | /<slug>/manage/account (Account), /manage/membership (Membership) | Account is global and holds personal Notifications (`#notifications`) and Connected apps (`#connected-apps`) placeholder sections; Membership shows the current academy and the viewer's role and reserves Leave academy |
| Student portal | / (Home), /calendar, /lessons (My lessons; `?show=all` adds eligible releases), /assignments and /exams on student host (Home opens results and attendance in a floating sheet, and reads `?academy` in the browser from its header filter) | src/routes/learn/; one flat sidebar (and the same list in the phone menu and Search) covers every connected academy; `?academy=<slug>` in the page header narrows Home and shared pages to one academy and carries across them; Calendar keeps its view and period in the browser like the staff calendar |
| Student notifications | /notifications on student host | src/routes/learn/notifications/; announcements from every connected academy, with the Notes filter; `notifications` is a reserved student global path |
| Student account | /profile on student host | src/routes/learn/profile/ renders personal account settings from the Account menu |
| Student academy links | /<slug> on student host | No academy page: a connected academy redirects to `/?academy=<slug>`, an unrelated one is not found; /<slug>/lessons, /assignments and /exams redirect to the shared list filtered to that academy. Retired /courses, /discover and their academy forms are not found; they stay reserved slugs |
| Student items | /<slug>/lessons/<lessonId>, /<slug>/assignments/<id>, /<slug>/exams/<examId> on student host | Concrete routes under src/routes/learn/academy/$academySlug/; each item stays in its academy |
| Bookings | /<slug>/manage/bookings | Booking settings and registrations; /manage/bookings/review, /bookings/review and /settings/booking redirect here |
| Parent report | Shared as /report/<code> on the root host (`parentReportHref`), which redirects to /report#<code> on the student host | Public, outside authenticated layouts, canonical host enforced; the page posts the secret from the fragment to a server function. The 12-character code appears in the short link's request path. Staff preview (the same page, staff membership instead of the link): /report/preview/<academyId>/<recordId> |
| Public booking | /invite/booking/<token>, /invite/booking/<token>/join on student host | Public form (signed out allowed, canonical host enforced); /join only stores the booking entry and opens academy onboarding. Built with `studentBookingHref` |
| Authentication/setup | /auth/* and /onboarding/* | Existing authentication/onboarding files |
| HTTP API | /api/* | No page rewrite; existing handlers authorize independently |

A catch-all navigation destination is not proof its product workflow is implemented. Inspect its page and domain before claiming it as a working feature. Student navigation lists only pages with working routes; successful academy onboarding lands on `/?academy=<slug>`.

## URL and authority rules

Use the routing public API for canonical links and allowlisted return destinations. `studentAcademyPath(slug, path)` builds same-host student academy links; `studentListPath(section, slug?)` builds a shared student list link, filtered to one academy when given; `studentAcademyHref` builds the absolute canonical URL. Host descriptors never establish membership. Resolve academy authority independently; switching academies must discard source record IDs and filters.

Production domains, DNS and preview-cookie trust remain environment setup. Do not invent an owned domain from fixtures or trust forwarded hosts for public links. Outside production, the optional server-only EDRA_DEV_TUNNEL_HOST adds one exact host[:port] (for example mones.ddns.net:3000) as a staff-host alias for a phone-reachable development tunnel. It is unset by default, compared case-insensitively with no wildcard or suffix matching, ignored when malformed (scheme, path, userinfo, wildcard or control characters) and ignored entirely when NODE_ENV is production. It never belongs in VITE_* configuration and does not change cookies, return-destination allowlists or academy authority. A production host must be configured as a canonical HTTPS origin instead.

Vite allows that validated development hostname, and the SSR document includes an `edra-platform` metadata hint so client navigation retains the staff namespace on the tunnel. The hint affects presentation only, is ignored for unknown production hosts and cross-origin URLs, and never replaces gateway host checks or operation-level authorization. Canonical hosts always determine their own surface.

Generated assets use `/_build/assets/`. The `assets` academy slug remains valid on staff and student hosts; `/assets` is not a framework namespace. Keep infrastructure under underscore-prefixed paths that cannot be academy slugs.

The gateway in `src/lib/server/gateway.ts` refreshes the Supabase session before routing, forwards the updated cookies downstream and merges the emitted `Set-Cookie` and cache headers into its redirects and every downstream page, server-function and API response.

Legacy `/app/*` and `/learn/*` application links, imperative navigation and action redirects use document navigation through the gateway. This preserves the original legacy path/query before selecting an academy or redirecting to the canonical host. Their prefetch is disabled. Ordinary canonical links use Router navigation.

Student exam teardown uses `POST /api/student/exams/<examId>/departure` without a page rewrite. It requires the exact configured student Origin, ordinary cookie authority and the original fenced editor generation. Its response is private/no-store receipt metadata only. This route is source-integrated; cloud and hosted release gates are recorded in the exams module README.
