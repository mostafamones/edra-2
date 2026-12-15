# UI verification

Current inventory checked 2026-10-29. These are configured checks, not proof they ran on GitHub. Use [review](review.md) for acceptance and [data](data.md) for request budgets.

## What is enforced today

| Layer | Actual check | Limit |
| --- | --- | --- |
| Component/domain behavior | `npm test`, configured CI `web` job | Named behaviors only; mocks cannot establish backend authority |
| Targeted UI/cache tests | `npm run test:ui:unit` | Convenience subset, not the whole suite |
| Browser fixtures | `e2e/ui/*.spec.ts`, `npm run test:ui`, configured CI `ui` job | Home, Coupons, History, curriculum, student lessons, the staff concerns panel and student exam answering with synthetic data, not authenticated whole-app tests |
| Accessibility/layout samples | Axe, document overflow checks and selected keyboard flows | Not full WCAG conformance or usability proof |
| Review screenshots | CI `ui-review` artifact | Capture is not comparison or visual approval |
| Optional visual comparison | `EDRA_UI_VISUAL=1` for Coupons | No approved baseline set; not a default CI visual gate |
| Icon imports | ESLint restriction for Coupons and QueryContent | No repository-wide change-aware icon/protected-file gate installed |
| Trusted persistence/permissions | Disposable GitHub database checks and relevant integration tests | UI fixtures cannot replace these; never replay fixtures against shared cloud data |

## Match checks to the change

- **Small visual change.** Inspect the containing surface and diff. Check the affected rendering or interaction when it could regress. A spacing change needs a fit check. A menu move needs a keyboard path and a check that the old trigger is gone. Reuse earlier evidence for unchanged behavior.
- **Interaction or shared component.** Run the relevant test file, for example `npx vitest run src/components/shared/assessment/outline.test.tsx` from `web/`. Check a second consumer, a realistic failure or an alternate state as appropriate. Recheck affected behavior after fixes.
- **Implementation checkpoint.** Review the accumulated changes. From `web/` run `npm run lint`, `npm run typecheck`, `npm run build` and relevant tests for the batch. Reuse current results when the tested code is unchanged. Follow [worktree rules](../../../AGENTS.md#ui-iteration-and-checkpoints) for commits and pushes. Security and database verification retain their own requirements.
- **Documentation or skill changes.** Check links, examples and consistency, validate skill metadata, and try representative requests. No application build is required solely for documentation.

## Rendered review

For meaningful layout work, compare a normal and a demanding state when browser use is permitted. A picture of the first frame cannot establish scrolling, focus or recovery. Honor the owner's preview preferences and host tool rules. If visual inspection is unavailable, continue with source comparisons and targeted tests. State which visual checks remain unverified.

When live verification applies, follow the [test skill](../../../.agents/skills/test-edra/SKILL.md) and [local agent CLI](../technical/dev-agent-cli.md). Verify the checkout before trusting a server. For synthetic fixture checks see the [isolated harness](../../ui-preview/README.md). Leave tabs open only for a requested handoff when permitted. Preserve the owner's existing sessions. Use ordinary URLs and keep credentials and handoff URLs out of evidence.

## Evidence for the changed flow

1. Name the shortest complete journey and reference behavior.
2. Test relevant read/write states, role/scope transitions and return context. Explain inapplicable states instead of inventing them.
3. Test actual query consumers with a real QueryClient. Count transport calls when claiming network savings; distinguish loader evidence from network/database evidence.
4. For rendered checks, compare the candidate with its reference using the correct checkout. Inspect both themes, 360/1440 px samples, long mixed-language text, keyboard, open overlays, zoom/reflow and reduced motion as relevant. Check the real shell before claiming header/focus behavior.
5. Report mocked/live boundaries, commands/results and untested limits. Green tests do not override a failed task or visual review.

## Grow coverage deliberately

Add fixtures for changed real compositions/states. Extend the existing CI job rather than adding a parallel test stack. Use deterministic data/time and stable browser/OS/fonts for screenshot assertions. Obtain explicit review of initial baselines; never regenerate them merely to make failures pass. Failure screenshots are diagnostics.

Mones's failure simulator supports selected network/unavailable/timeout/permission/conflict cases. Auth is excluded. Use it for controlled review where applicable; synthetic permission failures do not prove permissions. Do not intercept auth merely to force expiry.

Remaining gaps: approved visual comparisons, broader change-aware static guards and more real-shell journeys. These are gaps, not installed guarantees or authorization for new dependencies.
