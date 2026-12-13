# Edra web UI review loop

Start with the [surface library](surfaces.md). Pick one close example and inspect the component where it is mounted. A small edit usually needs only that example, the affected code and a focused check. The [web rules](../../AGENTS.md) and [worktree checkpoints](../../../AGENTS.md#ui-iteration-and-checkpoints) apply to every agent.

1. Locate the exact surface, primary action and nearby behavior to preserve. Match the user's example and the closest Edra surface. A shared entity can have several presentations.
2. Implement the change. Inspect the result beside its reference. Remove unnecessary controls, spacing, navigation and repeated information. Fix what the comparison reveals.
3. Review the revised flow from entry to return. Check a relevant edge state and the behavior you meant to preserve. Repeat when a defect remains. Do not equate a clean diff with a successful visual review.
4. Keep related refinements local. At a checkpoint review the whole batch and run [verification](verification.md). For new layouts follow the [review guide](review.md) and preserve the owner's PR review.

## Read by need

| When | Open |
| --- | --- |
| Choosing between interaction patterns | [Patterns](patterns.md), [owner references](references.md) or [decisions](decisions.md) |
| Full record design | [Record design](record-design.md) |
| New workflow or substantial redesign | [Interaction quality](quality.md) and relevant [feature questions](feature-contract.md) |
| Reads, writes, permissions, cache, loading or derived counts change | [Data contracts](data.md) and the owning module's contract |
| Live evidence needed and permitted | [Verification](verification.md) and the [synthetic test skill](../../../.agents/skills/test-edra/SKILL.md) |

Use the [Edra UI skill](../../../.agents/skills/edra-ui/SKILL.md) for existing product surfaces. Reserve generic creative direction for an explicitly new visual brief. The [audit](audit.md), [research](research.md) and [pilot](pilot.md) provide background. They do not add acceptance requirements.

## Existing non-negotiable rules

- Existing shadcn primitives first. Do not hand-build equivalent dialogs, selects, menus or inputs. Compose Edra behavior outside `src/components/ui/`; protected primitives, `components.json` and theme tokens retain their approval rules.
- Hugeicons, stroke width 1.5. Official brand assets are the exception. The migration removed Tabler imports, including the separately approved protected primitive changes; do not reintroduce another general UI icon library.
- No unsolicited helper paragraphs, subtitles or info icons. Use concise labels. Short-delay action/status tooltips are permitted by the current owner rules and must preserve independent accessible labels. Validation, access restrictions and recovery feedback remain available.
- Empty datasets and no matching results replace the entire table, including headers and scroll wrapper. Keep relevant controls available. Tables have no perimeter border, keep distinct row separators, and a failed first read never shows empty headers.
- Filled cards are the default; border cards (transparent, border, no shadow) are for nested or same-fill surfaces and are chosen with an explicit variant, not descendant selectors.
- Use `FloatingSheet` for sheets. Entities with a details page have a compact sheet on the shared tabbed composition, available from authorized references and stackable; see [patterns](patterns.md). Prefer the app input wrappers and `DateInput`/`DateRangeInput` over native pickers.
- Major or drastic UI changes need the owner's explicit review before any pull request, including a draft, contains them.
- Server-side authorization and tenant boundaries remain mandatory, regardless of what a cached screen displays.
- Domain UI belongs in its module; shared compositions belong in `src/components/shared/`. Reuse the public module API rather than importing another module's internals.
