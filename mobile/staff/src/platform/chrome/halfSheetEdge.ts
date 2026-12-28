import { createContext, useContext } from 'react'

/**
 * Set by the half sheet, whose content runs under its bar: `top` is the bar's height (pages inset their scroll content
 * by it) and `edge` the height of their top soft edge beneath the bar. Undefined elsewhere.
 */
export const HalfSheetEdgeContext = createContext<{ top: number; edge: number } | undefined>(undefined)

/** How far short of the bar's bottom the half sheet's soft edge stops (UIKit feathers it past its element). */
export const HALF_SHEET_EDGE_TRIM = 16

/** The half sheet's bar height, for a page's scroll content top padding and indicator inset; 0 elsewhere. */
export function useHalfSheetTop(): number {
  return useContext(HalfSheetEdgeContext)?.top ?? 0
}
