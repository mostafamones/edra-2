import { createContext, useContext, useLayoutEffect } from 'react'
import type { ColorValue } from 'react-native'
import type { HeaderProps, SheetProps } from '../../features/sessions/screens/platform.ts'

export type FeatureSheetProps = SheetProps & {
  /** Assessments only reports user dismissals; Sessions also reports controlled dismissal. */
  notifyOnClose?: boolean
}

export const SheetContext = createContext(false)

/** Set by an iOS page sheet that draws its own SwiftUI navigation bar from the content's `Header`. */
export const SheetBarContext = createContext<((bar: HeaderProps | undefined) => void) | undefined>(undefined)

/**
 * Set by an iOS page sheet whose bar can show the system subtitle: `SheetIdentity` hands it the linked record line
 * instead of drawing it at the top of the content.
 */
export const SheetSubtitleContext = createContext<((subtitle: string | undefined) => void) | undefined>(undefined)

/** Sheet content's `Header` under `SheetBarContext`: hands its props to the sheet bar and renders nothing. */
export function SheetHeader(props: HeaderProps) {
  const setBar = useContext(SheetBarContext)
  useLayoutEffect(() => { setBar?.(props) })
  useLayoutEffect(() => () => setBar?.(undefined), [setBar])
  return null
}


/**
 * Set by an iOS page sheet whose content runs under its bar and to its bottom edge. The sheet keeps its content
 * between the bar and the home indicator unless a top `ScrollEdge` claims the space (`useSheetUnderBar`).
 */
export const SheetUnderBarContext = createContext<{ top: number; claim: () => () => void } | undefined>(undefined)

/** A top `ScrollEdge` in a sheet claims the space under the bar; returns the bar's height (0 when not claimed). */
export function useSheetUnderBar(enabled: boolean): number {
  const underBar = useContext(SheetUnderBarContext)
  const inBar = !!useContext(SheetBarContext)
  const claim = enabled && inBar ? underBar?.claim : undefined
  useLayoutEffect(() => claim?.(), [claim])
  return claim ? underBar?.top ?? 0 : 0
}
