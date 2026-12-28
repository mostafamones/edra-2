export const MORPH_MS = 260;

/** Fallback bound if an iOS Image `onLoadEnd` callback does not fire during modal prep. */
export const ICON_READY_FALLBACK_MS = 64;

/**
 * Non-overlapping crossfade ranges over normalized morph `progress` (0 = pill, 1 = menu).
 * Keeping a clean gap between [0, 0.3] and [0.55, 1] prevents the pill replica and menu items
 * from overlapping each other or spilling outside the morphing glass shape.
 */
export const REPLICA_FADE_RANGE = [0, 0.3] as const;
export const MENU_FADE_RANGE = [0.55, 1] as const;

export type MorphPhase = "preparing" | "open" | "closing" | "handoff" | "dismissed";

export function initialMorphPhase(morph: boolean): MorphPhase {
  return morph ? "preparing" : "open";
}

/**
 * Whether the modal's visual layer is opaque.
 * For morphing pills, this stays strictly locked to the trigger's `covered` state so exactly one
 * glass capsule (either the trigger or the modal) is ever visible on screen:
 * - preparing: trigger visible, modal hidden (waits for UIKit presentation, layout, and icon decode)
 * - open / closing: trigger hidden, modal visible
 * - handoff / dismissed: trigger visible, modal hidden (waits 1 frame before UIKit dismisses Modal)
 */
export function isMorphOverlayVisible(morph: boolean, phase: MorphPhase): boolean {
  if (!morph) return true;
  return phase === "open" || phase === "closing";
}

export function isMorphExpanded(morph: boolean, phase: MorphPhase): boolean {
  return morph && phase === "open";
}

export function canBeginMorphOpen(
  phase: MorphPhase,
  shown: boolean,
  hasRect: boolean,
  iconsReady: boolean,
): boolean {
  return phase === "preparing" && shown && hasRect && iconsReady;
}

export function nextPhaseOnDismiss(morph: boolean, phase: MorphPhase): MorphPhase {
  if (!morph) return "dismissed";
  if (phase === "open") return "closing";
  if (phase === "preparing") return "dismissed";
  return phase;
}

export function nextPhaseOnCloseAnimationEnd(phase: MorphPhase, finished: boolean): MorphPhase {
  return finished && phase === "closing" ? "handoff" : phase;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function replicaOpacityAt(progress: number): number {
  const [start, end] = REPLICA_FADE_RANGE;
  return 1 - clamp01((progress - start) / (end - start));
}

export function menuOpacityAt(progress: number): number {
  const [start, end] = MENU_FADE_RANGE;
  return clamp01((progress - start) / (end - start));
}
