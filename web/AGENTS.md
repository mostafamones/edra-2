# Edra engineering rules

## Workspace planning rules

- Follow the repository-root `../AGENTS.md`: threads with `Master` in their title, or declared Master threads by the owner, are planning-only. Application implementation must happen in a separate implementation thread.
- The repository-root `../plans.md` is restricted deferred context. Do not read, search, or use it unless the owner directs you. `After v1:` authorizes recording the supplied item only; it does not authorize implementation or broader backlog review.

## Source of truth

- Use `docs/README.md` to find product and current integration references. Master threads read relevant product context; implementation agents use their self-contained plan and its assigned final product sections, plus applicable engineering/API references.
- Preserve owner-approved product decisions. Master threads update affected documentation after agreeing changes with the owner and before exporting implementation plans. Routine factual corrections may be made without reopening settled decisions; proposals stay outside final requirements.
- Follow the root contradiction-review rule: Master threads list relevant documentation/code conflicts with file and section references, recommend which behavior to retain, and propose edits where the conflicting documentation lives. Settle consequential choices with the owner before exporting the affected implementation plan; implementation agents report unresolved conflicts rather than silently choosing a rule.
- Build the smallest complete vertical slice needed for the current milestone. Do not implement deferred MVP features or model the entire product in one migration.

## Architecture and repository

- This repository supports the `web/` application/API and a sibling `mobile/` native Swift/SwiftUI instructor client, with native Kotlin Android planned under its confirmed milestone. The backend remains a modular monolith, not a collection of microservices. Supabase provides Postgres, Auth, Row Level Security (RLS), Storage where appropriate, and Realtime where useful. Each application keeps its own dependencies, build, verification, and release process; do not migrate the web toolchain or introduce root workspace orchestration solely for mobile setup.
- Mobile uses the documented token-authenticated API and Supabase Auth. Keep business rules and trusted mutations in the web domain modules/database; do not expose server functions as a native API, import mobile UI into web, or duplicate backend rules in the mobile client. Share deliberate API contracts rather than module internals.
- Follow the root guidance's owner-authorized native instructor companion scope despite older product documents excluding native apps. This scoped clarification does not authorize building the whole web dashboard on mobile or performing implementation in a Master thread. Mobile-specific engineering guidance lives in `../mobile/AGENTS.md`; this file's TanStack Start and shadcn requirements remain scoped to `web/`.
- The database is cloud-hosted Supabase. Use the configured cloud project and available Supabase connection or tools; do not look for a running local database, start a local Supabase/Docker stack, or require local database setup unless the owner explicitly requests it. Local migration files and Supabase configuration are not evidence of a local database.
- Automated GitHub Actions database tests create, migrate, verify, and discard a fresh Supabase instance on the GitHub runner. Use these disposable CI databases for SQL assertions, RLS, constraints, transactions, concurrency, and migration replay. Do not seek, provision, or require a separate cloud test project or branch. This does not authorize local developer stacks, shared-database resets, or changes to shared cloud databases. Hosted integration checks use the configured application development project when relevant and authorized.
- Keep related business logic in `src/modules/<domain>/` (for example, `academies`, `students`, `attendance`, and `content`). A module owns its validation, authorization rules, queries, mutations, domain services, and feature-specific components.
- Keep `src/routes/` focused on routes, layouts, page composition, and server routes. Do not place substantial business rules in pages or route handlers.
- Keep `src/components/ui/` for CLI-added shadcn primitives. Put reusable Edra components in `src/components/shared/`; put feature-specific components inside their owning module.
- Keep small cross-cutting infrastructure in `src/lib/`. Keep external video and messaging providers behind adapters so provider-specific details do not spread through domain code.
- Give each module a small, explicit public API. Do not import another module's internal queries, policies, or components directly. When modules need to collaborate, use their public services or a deliberately shared domain contract.
- Prefer ordinary functions and clear module boundaries over unnecessary abstraction. Do not introduce a new package, service, queue, or framework solely for hypothetical future scale.

## TanStack Start and application boundaries

- Follow current TanStack Start, Router, Vite, and Cloudflare documentation and installed APIs; do not rely on remembered conventions.
- Use ordinary components and serializable loader data. Keep sensitive work in validated server functions or server routes; protect server-only imports.
- Perform trusted mutations and sensitive reads on the server. Validate inputs at trust boundaries, authorize each operation, and keep secrets out of client code.
- Do not use a hidden button or client-side filtering as an authorization mechanism.

## Tenant security and data integrity

- Scope every academy-owned operation to a trusted academy context and verify the actor's membership and role. Never trust a browser-supplied academy ID by itself.
- Enforce authorization server-side and through Supabase RLS. Keep the permission matrix default-deny.
- Put permanent invariants in database constraints, transactions, and RLS where appropriate—not only in UI validation.
- Keep multi-write workflows atomic. Make publication and externally retried operations idempotent where the product contract requires it.
- Preserve published academic history. Correct or archive used records instead of casually hard-deleting them.

## Database schema migrations

- Keep schema changes in `supabase/migrations/` as timestamped, descriptive SQL migrations. The existing `foundation.sql` is a preserved legacy baseline; do not rename or rewrite it without the owner's approval.
- Each new migration should cover one coherent schema change or vertical slice. Include the related constraints, indexes, RLS policies, grants, and database functions needed to make that change safe.
- An uncommitted migration used only locally may be edited. Once committed or applied to a shared environment, do not rewrite it; add a corrective migration.
- Never make an undocumented dashboard-only schema change. Routine non-destructive migrations are pre-approved during authorized implementation, including configured cloud targets; no separate confirmation is required.
- Destructive or hard-to-reverse migrations require the owner's approval and a data-preservation or rollback plan.
- Automated GitHub Actions database tests create, migrate, verify, and discard a fresh Supabase instance on the GitHub runner. Use these disposable CI databases for SQL assertions, RLS, constraints, transactions, concurrency, and migration replay. Do not seek, provision, or require a separate cloud test project or branch. This does not authorize local developer stacks, shared-database resets, or changes to shared cloud databases. Hosted integration checks use the configured application development project when relevant and authorized.
- Regenerate and commit Supabase TypeScript database types when the schema changes. Keep application types aligned with the actual schema.
- Verify database constraints, policies, transactions, concurrency, and migrations through the disposable GitHub Actions database job. Never replay fixture suites or reset the shared cloud database for verification. Report unavailable CI or hosted integration evidence accurately. Routine non-destructive application migrations remain pre-approved during authorized implementation; destructive or hard-to-reverse migrations still require explicit owner approval.

## shadcn and components

- For UI work, follow the [Edra UI review loop](docs/ui/README.md). Start with the closest matching surface and read only relevant guidance.

- Use `@hugeicons/react` with `@hugeicons/core-free-icons` for ordinary application UI icons with `strokeWidth={1.5}`. Brand logos use official assets and their brand colors unless a different variant is explicitly specified; the multicolor Google sign-in logo is allowed. Use Hugeicons-compatible types for ordinary icon contracts; brand assets may use a separate image/component. Do not introduce or retain Tabler, Lucide, `react-icons`, or another general UI icon library in application source. Follow the protected-file rules below for shadcn primitives and `components.json`, including icon-library configuration changes.
- For every new or migrated UI component, first identify the applicable shadcn primitives. If shadcn provides a suitable foundation, agents must use it—either an existing primitive or one added with `npx shadcn@latest add <component>`. Agents must not hand-build an equivalent primitive. If no suitable shadcn primitive exists, explain the gap and ask the owner before creating a custom foundation.
- Agents must not manually create, edit, delete, rename, or overwrite files in `src/components/ui/`. Do not use CLI overwrite flags. If the CLI proposes changing an existing primitive or protected design-system file, stop and ask the owner.
- `components.json` and the shadcn theme tokens in `src/styles/globals.css` are owner-only. Agents may edit unrelated application CSS without altering those tokens.
- Build Edra-specific behavior, styling, and variants through wrappers or composed components outside `src/components/ui/`; do not fork or patch the shadcn primitive.
- Give each file one clear purpose. A component file should have one primary exported component; small private helpers or inseparable subcomponents are fine.
- Keep filenames as short as the containing path allows. Let folders carry the context: use `src/modules/onboarding/components/footer.tsx` and `src/modules/auth/components/forms/login.tsx`, not `onboarding-footer.tsx` or `login-form.tsx`. Avoid repeating a parent folder name or adding generic filename suffixes such as `-component` or `-form`; add a qualifier only when needed to distinguish sibling files. Keep exported component names descriptive, such as `LoginForm` inside `forms/login.tsx`.
- Before creating another similar component, check whether one reusable component with explicit variants or props can serve the cases cleanly. Do not force unrelated behaviors into a giant configurable component.
- Keep accessibility, loading, empty, error, and responsive states consistent with the chosen primitives.
- **Filled cards** are the default: the shadcn `Card` with its default background and no border. **Border cards** mean the shadcn `Card` with a fully transparent background, a border outline only and no shadow (`border bg-transparent shadow-none`). Use border cards for nested or same-fill surfaces that need depth, such as cards inside a floating sheet, and otherwise only when explicitly requested. Select the variant explicitly on the card (`cardVariant` in `src/components/shared/card-variant.ts`, passed through a `variant` prop); do not outline cards through broad descendant selectors such as `[&_[data-slot=card]]:ring-1`.
- All tables must have an empty state that replaces the table and does not sit inside it. For both no records and no matching search/filter results, conditionally render a composed shadcn empty state instead of the entire table, including its headers, body, and table scroll container. Never put the empty state inside a table row or cell. Keep relevant surrounding controls available, including clear filters and permitted create actions.
- Tables never have a border around their perimeter: no rounded or outlined wrapper around the table or its scroll container. Keep distinct row separators. A failed first read shows its error and recovery instead of empty table headers; a failed refresh keeps the last loaded data.
- Always use `FloatingSheet` and its matching exports from `@/components/ui/floating-sheet` for application sheets. Never import the normal sheet primitives directly in application code. Use border cards inside floating sheets.
- Every entity with a details page has a named compact sheet (for example `StudentSheet`, `LessonSheet`, `AssessmentSheet`, `SessionSheet`) available from authorized references. Sheets stack over the current window through `SheetStackProvider` (`src/components/shared/sheet-stack.tsx`); closing a layer returns to the previous sheet's tab, scroll, input and focus. Each sheet keeps an explicit link to its full page, and leaving through it respects the sheet's unsaved-draft guard. Portals without a sheet stack, including the student portal, keep plain links and never receive staff data.
- Staff and student floating sheets share one tabbed composition (`TabbedSheet`/`TabbedSheetPanel` in `src/components/shared/tabbed-sheet.tsx`): accessible dialog title, line tabs as the visible title, Close, scrolling panels and focus return. Domains supply data, permissions and save/close guards. When roughly 80% of a component's structure and interaction matches another, search both portals and all modules, then extract the common composition with explicit variants instead of copying it.
- Prefer the app input wrappers in `src/components/shared/app-input.tsx` and accessible shadcn or custom controls over native browser pickers. Use `DateInput` for single dates and `DateRangeInput` for genuine ranges instead of native date, datetime or range picker UI, preserving the field's time zone, open-ended and clearing semantics.

## Verification and change safety

- During UI iteration, run focused checks after meaningful changes. Run full lint, typecheck, build and relevant tests once at the [implementation checkpoint](../AGENTS.md#ui-iteration-and-checkpoints). Keep existing verification for non-UI changes.
- Full verification means `npm run lint`, `npm run typecheck`, `npm run build` (Vite), and relevant tests. Add an appropriate test setup when the first feature needs one.
- During implementation, run checks appropriate to the changed behavior. Verify database behavior, authorization, tenant isolation, and concurrency through the disposable GitHub Actions database job. Documentation-only and presentation-only changes do not require manual database testing. Hosted integration checks use the configured application development project when relevant and authorized; they do not require a separate cloud test database. Do not manually repeat a passing CI run unless subsequent changes or unresolved concerns justify it.
- Test security-sensitive paths from an unauthorized and a cross-academy perspective, not only the happy path.
- Report what was tested, what could not be tested, and why.
- Preserve user changes. Do not make unrelated rewrites or edit owner-controlled specifications and design-system files without approval.
- Treat changes to this `AGENTS.md` as sensitive: discuss the proposed wording with the owner and obtain approval before editing it.
