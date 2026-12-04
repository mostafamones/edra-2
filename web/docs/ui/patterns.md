# UI and interaction patterns

Read [status and authority](README.md) first. These are source-backed reuse recommendations; unresolved visual choices remain in the [audit](audit.md).

## Composition map

All paths below are relative to `web/src/`.

| Feature family | Start from | Reuse boundary |
| --- | --- | --- |
| Public marketing | [`modules/marketing/home.tsx`](../../src/modules/marketing/home.tsx), [`pricing.tsx`](../../src/modules/marketing/pricing.tsx), [`nav.tsx`](../../src/modules/marketing/nav.tsx), [`footer.tsx`](../../src/modules/marketing/footer.tsx) | Share the public navigation, footer and auth-aware CTA. Use real product imagery and a short, intentional section sequence. |
| Staff Home | [`modules/home/page.tsx`](../../src/modules/home/page.tsx), [`view.tsx`](../../src/modules/home/view.tsx), [Home README](../../src/modules/home/README.md) | Use the full-width dashboard for academy work. Preserve role-aware quick actions, the header's Today ticker, useful chart context and real record destinations. |
| Staff Calendar | [`modules/calendar/page.tsx`](../../src/modules/calendar/page.tsx), [`details.tsx`](../../src/modules/calendar/details.tsx), [Calendar README](../../src/modules/calendar/README.md) | Share the same event projection across desktop Month/Week/Agenda and the mobile daily agenda. Reuse event popovers and canonical actions. |
| Schedules and Sessions | [`modules/schedules/components/schedules-page.tsx`](../../src/modules/schedules/components/schedules-page.tsx), [`modules/sessions/components/today.tsx`](../../src/modules/sessions/components/today.tsx), [`history-table.tsx`](../../src/modules/sessions/components/history-table.tsx) | Use day rows for planned work, compact live cards for actions, and the dated, week-paged table for session history. Reuse the schedule sheet for contextual create/edit. |
| Attendance | [`modules/attendance/components/sheet-table.tsx`](../../src/modules/attendance/components/sheet-table.tsx), [`publish-dialog.tsx`](../../src/modules/attendance/components/publish-dialog.tsx) | Keep roster paging and the finalization review distinct. Show status totals and the fate of untracked students before confirmation. |
| Concerns and contextual messaging | [`modules/concerns/components/panel.tsx`](../../src/modules/concerns/components/panel.tsx), [`modules/home/components/concerns.tsx`](../../src/modules/home/components/concerns.tsx) | Open the existing panel from a record or dashboard entry. Keep conversation context within the same academy and clear it at academy, account or preview boundaries. |
| Staff list | `modules/assessments/components/page.tsx`, `modules/content/coupons/page.tsx`, `components/shared/filter-popover.tsx` | Choose the appropriate paginated list, controls and table/empty replacement; assessment-specific grouping and permissions remain in its module |
| Color labels | `modules/labels`, `lib/palette.ts` | Reuse the module's label catalog and named shared palette; preserve written labels and selection state |
| Student courses | `modules/learning/components/units-list.tsx`, `view-settings.tsx`, `modules/content/student-cards.tsx` | Reuse course presentation and local view settings; do not treat a loaded page as a complete catalog |
| Student grouped lists | `modules/learning/components/section.tsx` | Preserve each academy's result/error independently; one failed academy must not hide successful ones |
| Staff student overview and record | [`modules/students/records/components/student-sheet.tsx`](../../src/modules/students/records/components/student-sheet.tsx), [`student-card.tsx`](../../src/modules/students/records/components/student-card.tsx), [`details-page.tsx`](../../src/modules/students/records/components/details-page.tsx) | Open the overview sheet from a row or a dashboard entry. Reuse the identity card and keep the full Record destination and direct tab actions available. |
| Settings and management | [`routes/-components/settings-page.tsx`](../../src/routes/-components/settings-page.tsx), [`modules/navigation/manifest.ts`](../../src/modules/navigation/manifest.ts), `components/shared/settings-group.tsx`, `settings-row.tsx` | Give each management destination its own sidebar entry and accessible page heading. Group related controls on that page and reuse the narrow settings shell. |
| Simple form | `components/shared/app-input.tsx`, existing `ui/field` primitives | Reuse label/error semantics; legacy icons in wrappers need separate migration, not duplication |
| Assessment authoring/marking | `components/shared/assessment/README.md` | Use shell, workspace, parts and marking contracts; modules supply validation, commands and domain differences |
| Content editing | `modules/content/components/editor.tsx`, `modules/content/panels.ts` | Reuse saved-versus-local state and shared panel queries; do not turn assessment authoring into a content-editor fork |
| Staff content library | [`modules/content/components/list.tsx`](../../src/modules/content/components/list.tsx), [`sheet.tsx`](../../src/modules/content/components/sheet.tsx), [`unit-card.tsx`](../../src/modules/content/components/unit-card.tsx) | Reuse the compact unit card and contextual tabs, including Overview. Offer the dedicated editor through Open editor. Keep labels, progress, draft state and publication behavior in the owning module. |
| Question Bank | [`modules/question-bank/library.tsx`](../../src/modules/question-bank/library.tsx), [`collections.tsx`](../../src/modules/question-bank/collections.tsx), [`import.tsx`](../../src/modules/question-bank/import.tsx), [module README](../../src/modules/question-bank/README.md) | Reuse the library for browsing, labels and collections. Keep PDF import and review in the dedicated workspace with its own draft and save flow. |
| Search/short command | `modules/navigation/search/menu.tsx`, `modules/sessions/components/command.tsx` | Searchable choices → review → deliberate action; reuse the real command primitive |
| Academic audience | `components/shared/level-track.tsx`, `modules/sessions/components/audience-filter.tsx` | Reuse dependent selection behavior appropriate to the domain; filters are not enrollment authority |

## Page and visual composition

- Start with `page-shell`, defined in `src/styles/globals.css`, instead of recreating page padding and maximum width. Use existing semantic classes (`bg-card`, `text-muted-foreground`, `border-border`, etc.). Do not invent per-feature colors or edit owner-controlled tokens.
- For color-coded features use the central named palette in `src/lib/palette.ts`; see `docs/engineering/brand.md`. Existing assessment tooltips do not authorize adding unsolicited helper tooltips to new features.
- Staff pages already have `HeaderActions`, which portals actions into the site header. Use that slot for the same page family rather than adding duplicate action bars. Test the real header at narrow widths: a mocked portal does not prove the action is visible.
- Student lists place discovery/filter controls beside the title. Do not force them into a staff-only header slot.
- Preserve the nearest reviewed family's heading/density and card structure. Current screens disagree on heading weight and nested maximum widths; those details are not yet a universal standard.
- Keep the primary task visible. Put infrequent row actions in the existing menu/sheet pattern, and destructive actions behind the domain's existing confirmation. Do not introduce an extra confirmation for every ordinary save.
- At narrow widths, allow labels and action rows to wrap and inputs to shrink. Long Arabic/English names and codes must remain identifiable; don't rely exclusively on hover to reveal essential values. Do not put nested interactive buttons inside a whole-row link.

## Current surface details

- **Public home and Pricing.** The landing page leads with a real Students screenshot, then the instructor companion showcase, FAQ and final CTA. Use shared marketing navigation and footer, with shadcn navigation on desktop and an accessible sheet on mobile. Keep links actionable and preserve the signed-out signup/sign-in and signed-in app destinations on both routes. Pricing currently presents early access. Plans and prices need an approved product decision. Keep public visuals within the existing Edra type and tokens.
- **Staff Home.** Let actionable sections earn their space. Omit Alerts on a successful read with no work and let other content reflow. Keep failed live reads visible independently of the overview. Watch tabs and chart period controls use already loaded data. Treat missing measurements as unknown and link actionable rows to real, permitted workflows. The Home grid, full-width layout and row allocation belong to this dashboard.
- **Calendar.** Use Cairo dates and times across views and preserve the distinction between planned, recorded and past events. Use the shared event popover for details and available commands. Persist view preferences per account and academy, keep those preferences out of query identity when the read is unchanged, and use the mobile agenda at narrow widths.
- **Teaching workflows.** Keep planned schedules, active sessions and dated history legible as different states. Reuse the live session details and show recorded session names consistently in Calendar. Keep attendance edits explicit during tracking. Any automatic absent marks for untracked students belong to finalization, with the consequences visible before the user confirms.
- **Contextual records.** Carry the same compact identity card into the student or unit sheet. Open the requested tab directly from contextual menus and keep the dedicated record or editor reachable. Show progress where its scope is clear. For taught units, open the existing unit sheet so staff keep their attendance context.
- **Management and Concerns.** Use the navigation manifest and canonical destinations for management. Follow the same shell for Profile, Structure, Enrollment, Membership and Ownership. Keep permissions and destructive confirmation in their owning workflows. Reuse the Concerns panel and its scoped inbox for related entry points. Preview rows are bounded excerpts and the panel rechecks access when opened.

## Loading and motion

- Use [`LateSkeleton`](../../src/components/shared/late-skeleton.tsx) for Home/Calendar-style delayed loading. Its default is 400 ms. Match the loaded layout at each breakpoint, put the skeleton and loaded content in the same `relative` container, and keep essential headings, controls and accessible loading status available independently. Keep the decorative skeleton hidden from assistive tech. Use `QueryContent` for the actual read state and suppress its duplicate loader when composing both.
- Use `rise-in`, `rise-children` and [`rise()`](../../src/lib/rise.ts) where an existing entrance sequence fits. Sequence meaningful regions. Preserve each element's resting opacity, filter and stacking behavior, including past Calendar events and popovers. Keep already rendered content stable during background refresh and verify fast load, slow load, error and repeat navigation.
- Preserve reduced-motion behavior. Public scroll reveals can reuse [`Reveal`](../../src/modules/marketing/reveal.tsx) for below-the-fold content. Keep initial content visible in server HTML and ensure interaction, focus and access work independently of animation.

## Lists and selectors

Represent initial loading, loaded data, successful empty, no matches and failed load separately. A request error is never evidence of zero records. For a background failure, retain the last successful display with refresh/recovery feedback if retaining it is safe; do not destroy the working UI just because `isFetching` is true.

Use `FilterPopover` for compatible staff list filters; keep selection and reset behavior explicit. Reset pagination when the query scope changes. Preserve the relevant filters across pagination and return navigation. For dependent grade/track/group choices, clear invalid downstream values when the parent changes.

Use local derivation for view layout/grouping and complete loaded options. Use a server query when searching beyond a loaded page. “No matches in this page” and “No matches in the academy” are different promises; choose the intended scope before implementation.

## Forms and commands

- Every control needs an accessible label; an icon or placeholder alone is insufficient. Associate field errors with their inputs. Keep failed edits intact.
- Show pending state and guard repeated submissions in the command handler as well as the button. Keep the same request identity/payload for an uncertain retry when the domain supports idempotency.
- Separate a committed save from a failed follow-up refresh. Do not say “Save failed” after a confirmed write merely because a list refresh failed.
- Do not overwrite a dirty form with background data. Resolve version conflicts through the domain's explicit reload/reconcile path.
- Preserve product-specific save behavior. Content managers can publish current edits in one action; they should not be forced to save a draft first. Assessment draft/official-history rules are different and belong to their shared shell/domain.
- Search commands must work by typing and Enter, pointer and touch. Keep a visible back/close path, restore focus, and preserve useful search state on back. Escape behavior must follow the actual nested workflow rather than close an unrelated parent.
- The existing command shortcut is Cmd/Ctrl+K; the visible hint is `⌘ K` as requested by the owner. The Search button remains available. Do not use a global shortcut while ignoring editable targets or a pending consequential action.

## Required state decisions for a feature

| State | Expected interaction |
| --- | --- |
| Initial read | Named loading feedback; do not display a success-empty state yet |
| Empty / no matches | Replace the dataset; retain allowed create/reset/search controls |
| Read failure | Specific affected area and safe retry; preserve independent successful areas |
| Pending mutation | Disable duplicate command, show progress, retain context |
| Failed/uncertain mutation | Preserve input; retry safely or reconcile with persisted state |
| Conflict | Preserve local values and expose the domain's resolution; no silent overwrite |
| Forbidden / locked | No actionable link that leads to an avoidable denial/404; show the permitted recovery/status |
| Expired authentication | Use the auth flow; do not translate it into “check fields” or retry indefinitely |
| Not found | Distinct from permission, empty results and service failure where the server contract permits that distinction |

Not every feature needs every state. Record explicit exclusions instead of implementing fake general-purpose recovery. Test keyboard focus, long content, zoom/reflow and mixed-direction text on the actual composition; source inspection alone does not establish usability.
