# Edra workspace rules

These rules apply to the entire repository. Also follow `web/AGENTS.md` for the web application/API and `mobile/AGENTS.md` for the mobile application.

## Repository and application boundaries

- Edra supports two applications in one repository: `web/` is the TanStack Start web application and trusted API; `mobile/` contains the instructor companion. The instructor companion uses React Native on iOS and Android, with native iOS components for platform behavior. Each application has its own dependencies, build, verification, and release process.
- The backend remains a modular monolith in `web/` with cloud Supabase. The mobile application consumes the documented authenticated API and Supabase Auth; it must not duplicate attendance rules, import web server internals, or introduce a second backend.
- Do not add root workspace orchestration, shared packages, or migrate the existing web toolchain merely because both applications share a repository. Add shared contracts/tooling only when a concrete need justifies them.
- The owner has authorized mobile setup planning and repository guidance for the instructor companion scope. This clarification supersedes older product-document exclusions of native mobile for that scope only. It does not authorize implementing an app in a Master thread or expanding it into the full staff/student product.
- Keep app-specific rules scoped to the relevant folder. TanStack Start/shadcn web rules do not require native components to use browser-only primitives. Preserve shared tenant authority, history, verification, destructive-change approval, and planning-only rules.
- The repository-root `plans.md` remains restricted deferred context: do not read, search, or use it unless the owner directs you.

## Database environment

- Edra uses a cloud-hosted Supabase database. A local Supabase database is not the default development or verification environment.
- Use the configured cloud project through the available Supabase connection or tools. Do not look for a running local database, start a local Supabase/Docker stack, or require local database setup unless the owner explicitly requests it.
- Automated GitHub Actions database tests create, migrate, verify, and discard a fresh Supabase instance on the GitHub runner. Use these disposable CI databases for SQL assertions, RLS, constraints, transactions, concurrency, and migration replay. Do not seek, provision, or require a separate cloud test project or branch. This does not authorize local developer stacks, shared-database resets, or changes to shared cloud databases. Hosted integration checks use the configured application development project when relevant and authorized.
- Repository migration files and Supabase configuration do not imply that a local database exists. Routine non-destructive migrations are pre-approved during authorized implementation; only destructive or hard-to-reverse migrations require explicit owner approval. Preserve verification and history rules in `web/AGENTS.md`.

## Developer data edits

- When a task involves changing application data, start at [Agent data editing](web/docs/product/domains/development-tools.md#agent-data-editing) and consult the developer CLI guide for supported operations and usage. Run a data-changing command only when the owner explicitly requests the change, and keep the command within the requested scope.
- Use the CLI for supported edits to registered synthetic data. If the guide or command is unavailable, or the requested operation is unsupported, report the gap. Use a different write path only when the owner has authorized it.
- When the owner asks to remake a scenario on existing registered synthetic data, overwrite the named fixture state in place through the CLI. Keep the existing record identities and scope the override to the requested data.
- When adding a feature that introduces persisted state needed for development testing, add or extend a reusable developer data script for that state. Support generating synthetic records and enriching existing synthetic records in place where applicable. Document how agents run and verify the scenario through the developer CLI. Small scenario changes should work independently of full-academy recipes.

## Documentation and planning

- Deliver requested plans as complete, self-contained copy-paste text in the chat by default, including in Master threads. Do not create or update a plan file unless the owner explicitly requests one. Plans must be usable to start an implementation thread in a different worktree without relying on an uncommitted plan file. An explicitly requested plan file remains unstaged and uncommitted unless the owner explicitly asks to commit it.
- Use `web/docs/README.md` and `mobile/docs/README.md` for references; shared constraints live in `docs/engineering/`. Preserve the existing setup and agreed product rules. Review worksheets and temporary plans are not new development requirements.
- Master threads use product context and current technical evidence. Before exporting an implementation plan, settle relevant open decisions with the owner and update the affected documentation to the latest agreed terms. Do not invent restrictions or workflows to fill gaps.
- Implementation plans are self-contained. Implementation agents read the engineering/API references and only the final product sections assigned by their plan; unresolved discussions and review queues are not requirements. Ask about genuine consequential conflicts, not routine factual documentation corrections.
- Assume implementation plans will run in a separate worktree. Include the intended branch and, when configurable, worktree folder name using the naming rules below. State the required base commits and include all instructions needed without relying on the Master thread's working tree.

## Worktrees and branch names

- Name worktree branches `type/short-hyphenated-title`, using a lowercase conventional type such as `feat`, `fix`, `docs`, `refactor`, `test`, `ci`, or `chore`. The title must be lowercase and hyphenated, normally one to three words and never more than four; for example, `feat/student-suspension` or `fix/access-filter`.
- When the worktree folder name is configurable, use only the title portion, such as `student-suspension` for `feat/student-suspension`.

## Commit runs

- Never mark plan files with Git's intent-to-add flag (`git add -N` or `git add --intent-to-add`). Keep plans unstaged unless the owner explicitly asks to commit them; creating, updating, or exporting a plan does not authorize staging it.
- When the owner requests a "commit run", review the current changes, run the relevant verification checks, and create Git commits for the requested scope.
- Group related changes into focused, coherent commits. Stage each group separately, using partial staging when a file contains changes belonging to different groups. Create as many commits as needed to represent the work clearly.
- Give each commit a clear subject and a detailed message explaining what changed and why. Include relevant verification results and material limitations.
- On a separate non-`main` worktree, review, verify, commit and push completed work to its branch. Set the upstream on the first push when needed. The UI iteration rule below defines when UI work is complete. Other work keeps the per-prompt cadence. Never create an empty commit.
- Check the branch, HEAD, index and working diff at the start and again before staging. Other people or agents may be editing the same files. Inspect the staged patch, isolate your own hunks, and leave unrelated changes and staging untouched. If HEAD moves, recheck the combined result. Preserve history and report verification gaps.
- Outside the automatic worktree workflow, push only when the owner explicitly requests it or invokes "Commit docs" below.

### UI iteration and checkpoints

- Treat related visual feedback as one design iteration across turns. A tweak to spacing, wording, icons, alignment, control placement or a similar refinement stays local and unstaged by default. Keep working from those edits on the next turn. Do not commit or push each tweak, or fold it into an unrelated commit.
- Review the first implementation against the nearest example serving the same task in the same kind of surface. Fix specific mismatches, then review the changed flow again in context. A correct small edit can survive both passes unchanged. Do not invent extra work, force a redesign or wait for feedback between passes.
- A checkpoint is an explicit commit, push or wrap-up request, clear acceptance of the batch, PR preparation, or completion of a substantive, self-contained implementation after review. Keep an active design feedback session local until the owner accepts it or asks to wrap up, even if several small changes have accumulated. Another small prompt, a green test, elapsed time or the end of a turn alone does not close an iteration. If the owner asks for continued local iteration, keep it local.
- At a checkpoint, verify the accumulated scope under the relevant app rules and apply the worktree commit rules above. Group by coherent outcome. Keep major UI review before PRs. While iterating, mention once that edits are local, then report meaningful changes or limitations without repeating a checklist.
- For web work, use [Edra UI](.agents/skills/edra-ui/SKILL.md) and its [surface references](web/docs/ui/surfaces.md). Agents without skill discovery should read those files directly. For mobile, use native references and verification under `mobile/AGENTS.md`.

### Commit docs

- When the owner requests "Commit docs" (case-insensitive), that is explicit approval to review, commit all pending documentation changes, and push them directly to `main` without further confirmation. This includes `AGENTS.md`, product and engineering documentation, and module READMEs. Preserve restricted-file access rules and any explicit file exclusions.
- Verify that both the staged changes and the full outgoing commit range contain only documentation changes. Check the actual content, not just file extensions; do not include application code, dependencies, configuration, migrations or generated application files. Leave unrelated non-documentation changes untouched, and do not push existing non-documentation commits under this authorization.
- Follow the focused-commit and detailed-message rules above. Include `[skip ci]` in every documentation commit subject created by this command.
- Run documentation-appropriate checks, including `git diff --check` and checking affected references. Application tests/builds are not required for documentation-only changes. Push normally to `main`; this command does not authorize force-pushing or rewriting shared history.

## Pull request titles

- Name every pull request `type(scope): summary`. Both the type and scope are required, for example `fix(ci): stabilize database runner tests` or `docs(assessments): clarify submission rules`.
- Use a lowercase conventional type such as `feat`, `fix`, `docs`, `refactor`, `test`, `ci`, or `chore`, and a short lowercase scope identifying the affected application, domain, or component. Keep the summary concise, imperative, and accurate for the final changes in the pull request.
- Check the title before creating or updating a pull request, and revise it when the final scope changes.

## Owner review of major UI changes

- Major or drastic UI changes, such as a redesigned page, a new visual direction or a substantially different layout or interaction model, require the owner's explicit review before any pull request containing them is opened, including draft pull requests. Present the change for review first; until it is approved, keep it out of every pull request. Concrete fixes within an approved direction and shared existing visuals do not need this separate review.

## Pull request labels

- Agents MUST apply labels to every pull request they create, including draft pull requests. Draft status does not exempt a PR from labeling. Apply labels during creation where supported; otherwise apply them immediately afterward and verify the labels on GitHub before reporting completion.
- Enhancement is the default PR type and has no label. Feature PRs (`feat`) MUST omit a primary change-type label. For other primary purposes, agents MUST apply exactly one matching type label: `bug` for fixes (`fix`), `documentation` for docs (`docs`), `refactor` for restructuring, `performance` for performance improvements (`perf`), `test` for test changes, `ci` for CI/CD changes, or `chore` for maintenance, dependencies, and tooling. A bug fix is not an enhancement. Choose the primary purpose for mixed changes; do not label a feature PR `test` merely because it includes tests. Area and size labels remain required for every PR.
- Every PR MUST also have the applicable application-level area labels: `area:web` for the web application and its trusted API, server logic, and database; `area:mobile` for the instructor companion; or `area:repository` for shared guidance, repository tooling, or CI. Most PRs need only one area label. Use multiple areas only when the PR directly changes more than one of these scopes; do not add an area merely because another application consumes the changed API. App-specific documentation uses the corresponding app area; shared documentation uses `area:repository`.
- Every PR, including drafts, MUST have exactly one size label based on the current GitHub PR additions plus deletions: `size:XS` for 0–49 changed lines, `size:S` for 50–249, `size:M` for 250–799, `size:L` for 800–1,249, `size:XL` for 1,250–1,999, `size:XXL` for 2,000–2,999, or `size:MEGA` for 3,000 or more. Use the full PR totals, including documentation, lockfiles, and generated files; do not estimate from commit count or file count. Read the totals using the GitHub API or `gh pr view --json additions,deletions`. After pushing updates, recalculate the size and replace any previous size label if needed. Size describes diff volume, not risk or review approval.
- Add `security` when the changes affect authentication, authorization, or other security controls. Add `breaking-change` when consumers need coordinated updates or migration steps. These supplement the required area and size labels and any applicable type label.
- When updating a PR or changing its scope, agents MUST recheck its labels, remove labels that no longer apply, and add any newly required labels. Preserve unrelated valid labels. Use the existing repository labels; if a required label is unavailable or a labeling operation fails, report the failure explicitly instead of claiming the PR is fully prepared.

## UI copy and helper text

- Do not add helper text by default anywhere in either application. This includes descriptions under fields, page subtitles, section introductions, card descriptions, and explanatory text beside controls. Add helper text only when the owner explicitly requests it.
- Use clear, concise labels and self-explanatory controls instead of explaining each field or part of a screen. Do not replace omitted helper text with unsolicited info icons or placeholder instructions.
- Tooltips for buttons and actions, and where useful for icons that communicate a state, are encouraged. Show them after a short, consistent delay. These tooltips are permitted without an explicit request for helper text; preserve accessible labels independently of tooltips.
- Keep actionable validation errors, required status feedback, and accessible labels available; these are functional UI feedback, not optional helper text.

## Table empty states

- All tables must have an empty state that replaces the table and does not sit inside it. This applies both to datasets with no records and to filters or searches with no results.
- Render the empty state instead of the entire table, including its headers and body. Do not place empty-state content inside a table row, cell, or table scroll container. Keep relevant surrounding controls available, such as search, clear filters, or a permitted create action.

## Master threads

- If the owner explicitly instructs you to implement, proceed with the requested implementation without checking whether the thread is a Master thread or asking for confirmation on that basis. This instruction overrides the planning-only restrictions below for the requested work; all other repository rules still apply.
- Otherwise, a thread whose title contains `Master` (case-insensitive), or which the owner explicitly identifies as a Master thread, is a planning-only thread. If the title is unavailable, use the owner's declaration; do not infer the thread title from a branch or file name.
- In a Master thread, discuss requirements, inspect relevant existing code without changing it, and export concrete implementation plans for agents working in separate implementation threads.
- Do not implement application code, change dependencies or configuration, run migrations, or execute implementation work through subagents from a Master thread. Requests for features in that thread are requests to plan them.
- Planning documents and explicitly requested `AGENTS.md` guidance may be created or updated in a Master thread. These documentation changes are permitted; application implementation belongs in a separate thread.
- Keep confirmed requirements separate from proposals and unresolved decisions. A plan is not authorization to execute it.
- When reviewing or planning a feature, Master threads identify contradictions between the relevant documentation, current implementation and the owner's agreed requirements. List each contradiction with file/section references, explain the difference, and recommend a resolution: plan implementation to match the agreed documentation, or propose exact edits to the affected documentation to match the agreed behavior. Settle the choice with the owner before treating it as an implementation requirement, then update the affected documentation and plan. Existing code does not automatically override an agreed product decision.

## Icons

- Use Hugeicons for every application UI icon, including navigation, actions, status indicators and loading indicators. Use a stroke width of `1.5` for application icons. Web uses `@hugeicons/react` with `@hugeicons/core-free-icons`; the mobile app uses bundled native-compatible assets derived from Hugeicons, with source/version/license attribution. Do not use the React DOM icon package in native code.
- Brand logos are an exception to the Hugeicons requirement. Use official brand assets and their brand colors by default, such as the multicolor Google logo for Google sign-in. Use a monochrome, filled or other variant only when explicitly specified. Brand assets do not need to fit a Hugeicons icon contract.
- Do not introduce or retain Tabler, Lucide or other general UI icon libraries in application source. Use Hugeicons-compatible types for ordinary UI icon contracts.
- Preserve the web shadcn rules in `web/AGENTS.md` and the native UI boundaries in `mobile/AGENTS.md`; the icon requirement does not authorize manual edits to protected primitives or design-system configuration.
