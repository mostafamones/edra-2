@AGENTS.md

# Antigravity verification cadence

- Do not run thorough verification (`npm run lint`, `npm run typecheck`, `npm run build`, or multi-file test runs) after every prompt run or iterative UI/copy edit.
- For small or iterative changes, skip heavy checks unless the owner asks for them, or run only a single fast, targeted check (such as one affected test file or `tsc --noEmit`) when non-trivial logic changed.
- Reserve full verification (`lint`, `typecheck`, `build`, broader test suites) for when the owner explicitly requests it (for example before opening a PR or at final wrap-up).
- Report accurately what was run and what was skipped in the final response.
