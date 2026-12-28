// Web `globals.css` motion, shared by native screens.
/** rise-in: 12 pt up, 600 ms, cubic-bezier(.22, 1, .36, 1), 70 ms stagger per index. */
export const RISE = { distance: 12, duration: 600, stagger: 70, bezier: [0.22, 1, 0.36, 1] as const }
/** A skeleton appears only when loading lasts longer than this. */
export const SKELETON_DELAY = 400
/** Then fades out over this once content is ready. */
export const SKELETON_FADE = 350
/** Shared pulse opacity range and half-cycle duration for skeleton bones. */
export const SKELETON_PULSE = { min: 0.42, max: 0.88, initial: 0.45, reduced: 0.7, duration: 820 } as const
