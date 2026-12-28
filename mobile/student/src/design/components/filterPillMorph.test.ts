import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MENU_FADE_RANGE,
  MORPH_MS,
  REPLICA_FADE_RANGE,
  canBeginMorphOpen,
  initialMorphPhase,
  isMorphExpanded,
  isMorphOverlayVisible,
  menuOpacityAt,
  nextPhaseOnCloseAnimationEnd,
  nextPhaseOnDismiss,
  replicaOpacityAt,
  type MorphPhase,
} from "./filterPillMorph.ts";

test("morph open waits for modal show, layout rect, and icon readiness before handing off", () => {
  const phase = initialMorphPhase(true);
  assert.equal(phase, "preparing");
  assert.equal(isMorphOverlayVisible(true, phase), false);
  assert.equal(isMorphExpanded(true, phase), false);

  assert.equal(canBeginMorphOpen(phase, false, false, false), false);
  assert.equal(canBeginMorphOpen(phase, true, false, true), false);
  assert.equal(canBeginMorphOpen(phase, true, true, false), false);
  assert.equal(canBeginMorphOpen(phase, false, true, true), false);
  assert.equal(canBeginMorphOpen(phase, true, true, true), true);
});

test("morph lifecycle preserves a single visible glass surface at every phase", () => {
  // Simulates the coupled trigger `covered` flag and modal overlay visibility across a full open -> close cycle.
  let phase: MorphPhase = initialMorphPhase(true);
  let triggerCovered = false;

  const visibleGlassLayers = () => (triggerCovered ? 0 : 1) + (isMorphOverlayVisible(true, phase) ? 1 : 0);

  // Preparing: real trigger stays visible while modal mounts invisibly.
  assert.equal(visibleGlassLayers(), 1);
  assert.equal(isMorphExpanded(true, phase), false);

  // Atomic open handoff: trigger hides and modal overlay shows in one commit.
  assert.equal(canBeginMorphOpen(phase, true, true, true), true);
  triggerCovered = true;
  phase = "open";
  assert.equal(visibleGlassLayers(), 1);
  assert.equal(isMorphExpanded(true, phase), true);

  // Dismiss starts the closing morph while keeping trigger hidden and modal visible.
  phase = nextPhaseOnDismiss(true, phase);
  assert.equal(phase, "closing");
  assert.equal(visibleGlassLayers(), 1);
  assert.equal(isMorphExpanded(true, phase), false);

  // Interrupted animation completion does not prematurely hand off.
  assert.equal(nextPhaseOnCloseAnimationEnd(phase, false), "closing");

  // Atomic close handoff: trigger uncovers and modal overlay hides in one commit before Modal dismisses.
  phase = nextPhaseOnCloseAnimationEnd(phase, true);
  assert.equal(phase, "handoff");
  triggerCovered = false;
  assert.equal(visibleGlassLayers(), 1);
  assert.equal(isMorphOverlayVisible(true, phase), false);

  // Duplicate dismiss calls during handoff are idempotent.
  assert.equal(nextPhaseOnDismiss(true, phase), "handoff");
});

test("early dismiss during preparing skips closing morph and never covers the trigger", () => {
  const phase = initialMorphPhase(true);
  const next = nextPhaseOnDismiss(true, phase);
  assert.equal(next, "dismissed");
  assert.equal(isMorphOverlayVisible(true, next), false);
  assert.equal(isMorphExpanded(true, next), false);
});

test("non-morph mode (reduced motion or iOS < 26) starts open, stays visible, and dismisses directly", () => {
  const phase = initialMorphPhase(false);
  assert.equal(phase, "open");
  assert.equal(isMorphOverlayVisible(false, phase), true);
  assert.equal(isMorphExpanded(false, phase), false);

  const next = nextPhaseOnDismiss(false, phase);
  assert.equal(next, "dismissed");
  assert.equal(isMorphOverlayVisible(false, next), true);
});

test("replica and menu opacity crossfade ranges never overlap and respect glass expansion/shrink timing", () => {
  assert.ok(REPLICA_FADE_RANGE[1] < MENU_FADE_RANGE[0], "replica must finish fading before menu starts");
  assert.equal(replicaOpacityAt(0), 1);
  assert.equal(menuOpacityAt(0), 0);
  assert.equal(replicaOpacityAt(1), 0);
  assert.equal(menuOpacityAt(1), 1);

  for (let i = 0; i <= 100; i += 1) {
    const p = i / 100;
    assert.ok(
      replicaOpacityAt(p) === 0 || menuOpacityAt(p) === 0,
      `replica and menu should not overlap at progress=${p}`,
    );
  }

  // Open curve: Easing.out(Easing.quad) -> 1 - (1 - u)^2.
  // At 50ms into the 260ms open morph, menu is still hidden so items don't bleed outside the growing glass.
  const openU50 = 50 / MORPH_MS;
  const openProgress50 = 1 - (1 - openU50) ** 2;
  assert.equal(menuOpacityAt(openProgress50), 0);

  // Close curve: Easing.out(Easing.cubic) -> (1 - u)^3.
  // By 50ms into the 260ms close morph, menu has fully faded out before the glass shrinks past the bottom row.
  const closeU50 = 50 / MORPH_MS;
  const closeProgress50 = (1 - closeU50) ** 3;
  assert.equal(menuOpacityAt(closeProgress50), 0);
  assert.equal(replicaOpacityAt(closeProgress50), 0);
});
