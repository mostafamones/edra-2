import { useState } from 'react'

/**
 * One sheet per detent instead of one sheet switching detents: on iOS a presented sheet whose detent changes keeps its
 * content laid out at the earlier height. Moving to a page in another detent closes the open sheet first and presents
 * the next one once that dismissal finishes; pages in the same detent replace each other in place.
 */
export type SheetHandoff<T> = Readonly<{ shown: T | null; pending: T | null }>

export const NO_SHEET: SheetHandoff<never> = { shown: null, pending: null }

export function presentSheet<T>(state: SheetHandoff<T>, next: T | null, detentOf: (sheet: T) => string): SheetHandoff<T> {
  if (next === null) return NO_SHEET
  // A sheet is still closing: the next one waits for its dismissal.
  if (state.shown === null) return state.pending === null ? { shown: next, pending: null } : { shown: null, pending: next }
  if (detentOf(state.shown) === detentOf(next)) return { shown: next, pending: null }
  return { shown: null, pending: next }
}

/** A sheet finished dismissing (swiped down, or closed for the next page): the waiting page, if any, presents now. */
export function sheetDismissed<T>(state: SheetHandoff<T>): SheetHandoff<T> {
  if (state.pending !== null) return { shown: state.pending, pending: null }
  return NO_SHEET
}

/** `visible(detent)` drives one `platform.Sheet` per detent; every sheet's `onDismiss` is `dismissed`. */
export function useSheetHandoff<T>(detentOf: (sheet: T) => string) {
  const [state, setState] = useState<SheetHandoff<T>>(NO_SHEET)
  return {
    /** The page on screen (null while closed or between two sheets). */
    shown: state.shown,
    /** True while a page is on screen or about to be. */
    active: state.shown !== null || state.pending !== null,
    present: (next: T | null) => setState((current) => presentSheet(current, next, detentOf)),
    dismissed: () => setState(sheetDismissed),
    visible: (detent: string) => state.shown !== null && detentOf(state.shown) === detent,
  }
}
