import type { ReactNode } from 'react'

export type TabSceneProps = Readonly<{
  /** The tab is the selected one. */
  active: boolean
  /** Changing it re-renders every tab, selected or not (the academy selection). */
  revision?: string
  children: ReactNode
}>

/**
 * `memo` comparison for one shell tab's content: true skips the render. A tab change re-renders the shell, which
 * rebuilds every tab's elements; only the selected tab draws them. Hidden tabs keep their last rendering (their own
 * models still update them) until they are selected again or the revision changes, so a switch renders one tab.
 */
export function sameTabScene(previous: TabSceneProps, next: TabSceneProps): boolean {
  if (previous.revision !== next.revision) return false
  if (!next.active) return true
  return previous.active && previous.children === next.children
}
