import type { ShellTab } from './contract.ts'
import type { LearningSegment } from '../features/learning/navigation.ts'
import type { TeachingView } from '../features/teaching/ui.tsx'

/**
 * The staff app's eight destinations. Each is a view of one of the five content stacks (`ShellTab`), so a
 * destination never owns state of its own: choosing one selects that stack and, where the stack has views, the view.
 */
export type Destination = 'home' | 'agenda' | 'sessions' | 'assessments' | 'lessons' | 'groups' | 'students' | 'concerns'

export const DESTINATIONS: readonly Readonly<{ key: Destination; title: string; icon: string; tab: ShellTab }>[] = [
  { key: 'home', title: 'Home', icon: 'hugeicons-home-07', tab: 'home' },
  { key: 'agenda', title: 'Timetable', icon: 'hugeicons-calendar-clock', tab: 'teaching' },
  { key: 'sessions', title: 'Sessions', icon: 'hugeicons-calendar-03', tab: 'teaching' },
  { key: 'assessments', title: 'Assessments', icon: 'hugeicons-checkmark-square-02', tab: 'assessments' },
  { key: 'lessons', title: 'Lessons', icon: 'hugeicons-book-open-01', tab: 'assessments' },
  { key: 'groups', title: 'Groups', icon: 'hugeicons-user-group', tab: 'teaching' },
  { key: 'students', title: 'Students', icon: 'hugeicons-users', tab: 'students' },
  { key: 'concerns', title: 'Concerns', icon: 'hugeicons-bubble-chat', tab: 'concerns' },
]

/** How many destinations the bar pins: the first three of the order. */
export const PINNED_COUNT = 3
export const DEFAULT_ORDER: readonly Destination[] = DESTINATIONS.map((d) => d.key)

export const destinationInfo = (key: Destination) => DESTINATIONS.find((d) => d.key === key)!

/**
 * The device's navigation choice: every destination in one order. The first three are the bar's pinned
 * destinations; the rest stay in More, in that order. There is no hiding and no separate pin choice.
 */
export type NavPrefs = Readonly<{ order: readonly Destination[] }>

export const DEFAULT_PREFS: NavPrefs = { order: DEFAULT_ORDER }

const isDestination = (value: unknown): value is Destination => DESTINATIONS.some((d) => d.key === value)

/** A stored value (JSON text or an object) back to preferences; anything but a complete order falls back to the default. */
export function parseNavPrefs(raw: unknown): NavPrefs {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw
    const { order } = (value ?? {}) as { order?: unknown }
    const complete = Array.isArray(order) && order.length === DEFAULT_ORDER.length && order.every(isDestination) && new Set(order).size === order.length
    return complete ? { order: order as Destination[] } : DEFAULT_PREFS
  } catch {
    return DEFAULT_PREFS
  }
}

/** The bar's destinations: the first three of the order. */
export const pinnedInOrder = (prefs: NavPrefs): Destination[] => prefs.order.slice(0, PINNED_COUNT)

/**
 * What the bar shows: the three pinned destinations, with the current one taking the last slot while it is not
 * pinned, so the bar always shows where you are.
 */
export function barDestinations(prefs: NavPrefs, current: Destination): Destination[] {
  const pinned = pinnedInOrder(prefs)
  return pinned.includes(current) ? pinned : [...pinned.slice(0, PINNED_COUNT - 1), current]
}

/** Moves the destination at `from` to index `to`, shifting the ones between; out-of-range moves change nothing. */
export function moveTo(order: readonly Destination[], from: number, to: number): Destination[] {
  if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return [...order]
  const next = [...order]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

/** Which destination a stack's current view is showing. */
export function destinationOf(tab: ShellTab, view: TeachingView, segment: LearningSegment): Destination {
  switch (tab) {
    case 'home': return 'home'
    case 'students': return 'students'
    case 'concerns': return 'concerns'
    case 'teaching': return view === 'agenda' || view === 'schedules' ? 'agenda' : view === 'groups' ? 'groups' : 'sessions'
    case 'assessments': return segment === 'lessons' ? 'lessons' : 'assessments'
  }
}

/** The stack and view a destination selects; a view already on the right side of a pair is kept. */
export function targetOf(key: Destination, current: { view: TeachingView; segment: LearningSegment }): { tab: ShellTab; view?: TeachingView; segment?: LearningSegment } {
  const { tab } = destinationInfo(key)
  switch (key) {
    case 'agenda': return { tab, view: current.view === 'schedules' ? 'schedules' : 'agenda' }
    case 'groups': return { tab, view: 'groups' }
    case 'sessions': return { tab, view: 'history' }
    case 'lessons': return { tab, segment: 'lessons' }
    case 'assessments': return { tab, segment: current.segment === 'exams' ? 'exams' : 'assessments' }
    default: return { tab }
  }
}

/** The page title a destination's stack shows. */
export const titleOf = (key: Destination) => destinationInfo(key).title
