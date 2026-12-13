---
name: edra-ui
description: Design, refine and review Edra web UI, from a single control or spacing fix to a complete workflow. Use for visual feedback, interaction changes and consistency checks on existing Edra screens, including follow-up edits.
---

Read [the short UI guide](../../../web/docs/ui/README.md) and pick the closest [surface reference](../../../web/docs/ui/surfaces.md). Paths below start at the repository root. Follow `AGENTS.md` and `web/AGENTS.md` even if a generic design skill suggests another direction.

## Locate the request

- Identify the user's next action, where they are and where they should land. Follow the actual render path to the component. Use the screenshot, surrounding controls and recent corrections to disambiguate repeated labels and icons. If two materially different targets remain equally plausible, ask one focused question.
- Match the container and task before the entity. A lesson sheet and a student sheet can be closer than the same lesson's sheet and page. Inspect the nearest production example, its parent and the relevant state. Compare what stays visible, what is secondary and what must remain unchanged.
- For a small correction, keep the good parts intact. For a new flow, compare two approaches by steps, lost context, discoverability and recovery. Choose one and implement it. Explain tradeoffs only when they matter. Respect explicit choices. Treat suggestions as design input when the owner invites judgment.

## Implement, critique, refine

1. **First pass, task and layout.** Follow the primary action with realistic content. Check whether a redundant title, card, action or transition can disappear. Match the reference's action placement, density, typography and alignment. Test the surrounding container, including the end of long content. A sticky action bar must leave the last row reachable.
2. **Revise.** Fix concrete issues in the owning component. If two views share data but give it different prominence, share the data and use the appropriate presentation for each. Check other consumers before changing a shared default.
3. **Second pass, behavior and regression.** Revisit the original request independently of the patch. Try the relevant difficult case, such as a long title, keyboard activation, another part, a locked record, or returning after an edit. Check both the requested change and a nearby behavior that should survive. Repeat after any material fix until the task works or a specific limit remains. Avoid cosmetic churn.

Use [verification](../../../web/docs/ui/verification.md) proportionately. For meaningful layout work, inspect actual rendered states when permitted and compare with the reference at a matching size. Respect requests to stop previewing. Use available screenshots, source and focused tests instead and state the visual gap. Do not send a preview after every tweak or claim visual verification from passing tests.

Keep related edits local through the [review checkpoint](../../../AGENTS.md#ui-iteration-and-checkpoints). Check the combined diff before staging. Report the result and material limits briefly. Never change approval status, product rules or persistent data just to complete a visual review.
