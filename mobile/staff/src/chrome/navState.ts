import { useSyncExternalStore } from 'react'

/** Whether the floating navigation bar's More menu is open (from its press until it starts collapsing). */
let moreOpen = false
const listeners = new Set<() => void>()

export function setMoreMenuOpen(open: boolean) {
  if (open === moreOpen) return
  moreOpen = open
  listeners.forEach((listener) => listener())
}

export function useMoreMenuOpen() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, () => moreOpen)
}

/**
 * Whether a stack is animating back to its root (from the root's will-appear until the pop lands or the swipe is
 * cancelled), so the floating bar can return with the back transition instead of after it.
 */
let routeLeaving = false
const leavingListeners = new Set<() => void>()

export function setRouteLeaving(leaving: boolean) {
  if (leaving === routeLeaving) return
  routeLeaving = leaving
  leavingListeners.forEach((listener) => listener())
}

export function useRouteLeaving() {
  return useSyncExternalStore((listener) => {
    leavingListeners.add(listener)
    return () => leavingListeners.delete(listener)
  }, () => routeLeaving)
}
