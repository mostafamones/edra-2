/** Top soft scroll edge height inside sheets beneath the native navigation bar. */
export const SHEET_TOP_EDGE = 8

/** Default bottom inset padding inside scrollable sheets without a floating footer. */
export const SHEET_BOTTOM_EDGE_BASE = 16

/** Bottom soft scroll edge height inside sheets, clearing the safe-area inset and optional floating chrome. */
export function sheetBottomEdge(bottomInset: number, footerHeight = 0): number {
  return Math.max(0, bottomInset) + Math.max(0, footerHeight)
}

/**
 * How much shorter than the safe area (status bar plus transparent navigation bar) a detail page's top soft edge is.
 * UIKit's soft effect feathers past its element, so a full-height edge bled onto the page's first content at rest.
 */
export const OVERLAY_BAR_EDGE_TRIM = 60

/** Extra bottom soft scroll edge height above the safe area on a full page with no floating bar over its rows. */
export const PAGE_BOTTOM_EDGE = 16

/** Bottom soft scroll edge height on a full page: the safe-area inset plus a short fade (or a floating bar's clearance). */
export function pageBottomEdge(bottomInset: number, extra = PAGE_BOTTOM_EDGE): number {
  return Math.max(0, bottomInset) + Math.max(0, extra)
}

/** Bottom soft scroll edge height behind floating bottom bars such as the universal search field. */
export function overlayBottomEdge(restInset: number, barHeight: number, extra = 12): number {
  return Math.max(0, restInset) + Math.max(0, barHeight) + Math.max(0, extra)
}
