/** Android keeps content below the status bar via insets; no iOS Dynamic Island blur overlay needed. */
export function StatusBarBlur(_props: { extra?: number } = {}) {
  return null
}

/** iOS-only soft bottom edge; Android draws nothing. */
export function BottomBarBlur(_props: { height: number }) {
  return null
}

/** iOS-only fixed-height soft scroll edge; Android draws nothing. */
export function ScrollEdge(_props: { edge: 'top' | 'bottom'; height: number; underBar?: boolean; homeEdge?: boolean }) {
  return null
}
