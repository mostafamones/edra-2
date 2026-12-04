# Implementing Edra UI

Use this guide before implementing a web feature. Follow `AGENTS.md` and the assigned product contract. The [current composition map](patterns.md#composition-map) reflects GitHub main at `084c1f4`, including the public homepage, staff Home, Calendar, Schedules, Sessions, Attendance, contextual record sheets and Question Bank. Use the [owner-calibrated references](references.md#owner-calibration-what-good-feels-like) for experience and density, and inspect the current implementation for the relevant page family.

## Start here

Use `edra-ui` in `.agents/skills/` or `.claude/skills/` as the entry point. Apply `frontend-design` as a critique of hierarchy, content and interaction within Edra's existing design system. Follow the public marketing references for public pages and the relevant app shell for signed-in workflows. Read [record design](record-design.md) for staff detail pages.

Use [design decisions](decisions.md) to choose the surface, [annotated references](references.md) for owner-calibrated examples, and [review](review.md) to evaluate the result. For a new composition, compare two approaches briefly and state why the chosen one fits the task. Small changes within a proven family only need their relevant difference.

Read only the applicable family and examples after this entry point. The owner runs the app/preview from VS Code: agents must not start or restart servers, including indirectly through tests. Use the running instance; CI may manage its disposable servers. Record visual review as pending when unavailable.

Use [finished interaction references](quality.md) to carry forward the decisions in Mones's assessments and learning flows, and to choose the behavioral evidence a PR needs.

1. Read the applicable repository rules and the feature's assigned product/API contract.
2. Choose a family from [patterns](patterns.md). Inspect its named component and tests before inventing a composition.
3. Read [data and cache](data.md). Identify what is already loaded, what is complete versus paginated, and which public module API owns each read/write.
4. Fill the short [feature contract](feature-contract.md) in the implementation plan or task notes. Keep it unstaged unless the owner asks to commit the plan. Resolve consequential product gaps before coding; routine choices already covered here do not need another question.
5. Implement the smallest complete flow, including failure recovery. Use [verification](verification.md) to supply evidence, not just a successful build.

## Existing non-negotiable rules

- Existing shadcn primitives first. Do not hand-build equivalent dialogs, selects, menus or inputs. Compose Edra behavior outside `src/components/ui/`; protected primitives, `components.json` and theme tokens retain their approval rules.
- Hugeicons, stroke width 1.5. Official brand assets are the exception. The migration removed Tabler imports, including the separately approved protected primitive changes; do not reintroduce another general UI icon library.
- No unsolicited helper paragraphs, subtitles or info icons. Use concise labels. Short-delay action/status tooltips are permitted by the current owner rules and must preserve independent accessible labels. Validation, access restrictions and recovery feedback remain available.
- Empty datasets and no matching results replace the entire table, including headers and scroll wrapper. Keep relevant controls available.
- Server-side authorization and tenant boundaries remain mandatory, regardless of what a cached screen displays.
- Domain UI belongs in its module; shared compositions belong in `src/components/shared/`. Reuse the public module API rather than importing another module's internals.

## Historical references

The [audit](audit.md) and [first pilot](pilot.md) document earlier iterations. Use the [component preview](../../ui-preview/README.md) for synthetic fixtures and the owner's running app for the full shell and visual comparison. A merged screen supplies implementation evidence. Owner review establishes a visual baseline.
