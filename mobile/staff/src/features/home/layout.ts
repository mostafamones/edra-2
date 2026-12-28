export const STAT_CARD_WIDTH = 246

/**
 * Scales Home stat cards up under large Dynamic Type / Android font scales so multi-word labels and deltas stay
 * readable without clipping, while leaving standard 1.0x cards at the approved 246 pt width.
 */
export function statCardWidth(screenWidth: number, fontScale: number): number {
  if (fontScale <= 1.05) return STAT_CARD_WIDTH
  const scaled = Math.round(STAT_CARD_WIDTH * Math.min(fontScale, 1.5))
  const maxVisible = Math.max(STAT_CARD_WIDTH, Math.floor(screenWidth - 48))
  return Math.min(scaled, maxVisible)
}

/**
 * Stacks Home's two quick-action cards vertically when font scaling would make a half-width card too narrow for
 * single-line titles like "Assessments", preventing mid-word breaks while keeping side-by-side layout at normal sizes.
 */
export function stackShortcuts(screenWidth: number, fontScale: number): boolean {
  return fontScale > 1.05 && screenWidth < 224 * fontScale + 100
}

/** Wide enough that the longest title ("Live Sessions") stays on one line; the third card peeks in further. */
export function shortcutCardWidth(screenWidth: number): number {
  return Math.max(150, Math.floor((screenWidth - 72) / 2))
}
