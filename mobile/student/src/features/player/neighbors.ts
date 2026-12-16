/**
 * Previous/next navigation and auto-advance, typed by the owner's own target (`T`, for example the lesson
 * page's item or lesson target). The owner decides what is adjacent and whether it is eligible, from the
 * lesson detail it has just read; the player never infers access from progress.
 */
export type PlayerNeighbor<T> = Readonly<{
  target: T;
  title: string;
  /**
   * `video`: an explanation or answer video that may start playing. `other`: anything else (a document, an
   * assessment, another lesson's page). Only a `video` can be auto-advanced to.
   */
  kind: "video" | "other";
  /** The owner's current answer that the target can be opened now (unlocked, available). */
  eligible: boolean;
  /** Shown as Next lesson instead of Next. */
  lesson?: boolean;
}>;

/** How the player asks to move: a tap on Previous/Next, or auto-advance after the video ended. */
export type NavigationReason = "previous" | "next" | "auto";

/**
 * The target to auto-advance to, or `null`. Only an eligible next video, only with auto-advance on, and
 * never an assessment or an answer selection.
 */
export function autoAdvanceTarget<T>(next: PlayerNeighbor<T> | null | undefined, autoAdvance: boolean): PlayerNeighbor<T> | null {
  if (!autoAdvance || !next) return null;
  return next.kind === "video" && next.eligible ? next : null;
}

/** Seconds of the cancellable Up next countdown before auto-advancing. */
export const AUTO_ADVANCE_SECONDS = 5;
