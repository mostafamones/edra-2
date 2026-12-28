import type { ComponentType, ReactNode } from 'react'
import type { Fetch } from '../core/api.ts'
import type { PlatformAccess } from '../features/access/platformTypes.ts'
import type { AssessmentPlatform } from '../features/assignments/platform.ts'
import type { Feedback } from '../features/assignments/environment.ts'
import type { LateAfterStore } from '../features/sessions/detail.ts'
import type { SessionsPlatform } from '../features/sessions/screens/platform.ts'
import type { ShellNavProps } from '../navigation/ShellNav.tsx'

// What the foundation injects into `EdraApp`. The composition owns every piece of state (selected tab, each
// tab's history, resets); these components only draw native chrome for it.

export type ShellTab = 'home' | 'teaching' | 'assessments' | 'students' | 'concerns'

export type TabsProps = Readonly<{
  /** Each tab's `content` mounts the first time that tab is selected and then stays mounted (`openedTabs`). */
  tabs: readonly Readonly<{ key: ShellTab; title: string; icon: string; content: ReactNode }>[]
  selected: ShellTab
  onSelect: (tab: ShellTab) => void
  /** Hide the tab bar while a full-screen route (a conversation) is pushed on the selected tab. */
  barHidden?: boolean
  /** The shell draws its own navigation bar, so the native one never shows. */
  nativeBarHidden?: boolean
  /** The shell's floating navigation (pinned bar, More menu, Search). Its `hidden` also clears the space pages leave for it. */
  shellNav?: ShellNavProps
  /**
   * Hidden tabs keep their last rendering until selected again (their own models still update them), so a tab change
   * renders only the tab shown. A new revision (the academy selection) re-renders every tab.
   */
  revision?: string
}>

/**
 * A controlled native stack. `root` has no navigation bar (it draws `PageHeader`); pushed routes draw their own
 * bar through `SessionsPlatform.Header`. `onPop(length)` reports a user pop (back button, swipe) to `length` routes.
 */
export type StackProps = Readonly<{
  root: ReactNode
  /** `modal`: presented full screen over the tabs (only where `AppChrome.modalRoutes`); it draws its own bars. */
  routes: readonly Readonly<{
    key: string
    element: ReactNode
    modal?: boolean
    /** An editor with unsaved-work protection: no back button or swipe; the screen's own Cancel decides. */
    guarded?: boolean
    /** Back swipe only from the leading edge (iOS 26 otherwise pops from anywhere), freeing horizontal drags for content. */
    edgeBack?: boolean
    /** iOS: a transparent bar over the page, which scrolls under it and draws its own soft edge (chat threads). */
    overlayHeader?: boolean
  }>[]
  onPop: (length: number) => void
}>

/** Photos-style large title with the academy name beneath; `trailing` builds the title-row button for a diameter. */
export type PageHeaderProps = Readonly<{
  title: string
  subtitle?: string
  trailing?: (diameter: number) => ReactNode
  /** Space between the status bar and the title, e.g. a page's fixed top bar; 8 by default. */
  topInset?: number
}>

export type AppChrome = Readonly<{
  Tabs: ComponentType<TabsProps>
  Stack: ComponentType<StackProps>
  PageHeader: ComponentType<PageHeaderProps>
  /** iOS: the assignment workspace is a native full-screen modal route, not a React Native Modal. */
  modalRoutes: boolean
}>

/** Settings' Appearance: `system` follows the device. */
export type AppearanceChoice = 'system' | 'light' | 'dark'

export type AppServices = Readonly<{
  /** Web `fetch` (global in React Native). */
  fetch: Fetch
  /** UUID v4 source for request ids and Idempotency-Keys (Hermes may lack `crypto.randomUUID`). */
  newId: () => string
  /**
   * Per-academy Late-after minutes kept on this device (iOS: `lateAfterMinutes.<sessionId>` UserDefaults keys).
   * Synchronous reads: the session screen shows the stored value when it opens.
   */
  lateDeadlines: (academyId: string) => LateAfterStore
  /** Haptics for marking and scanning. */
  feedback?: (kind: Feedback) => void
  /** The stored light/dark choice; applying it changes the whole app at once. */
  appearance?: Readonly<{ read: () => AppearanceChoice; choose: (choice: AppearanceChoice) => void }>
  /** The device's pinned destinations and menu order as stored JSON text (`null` when never chosen). */
  navigation?: Readonly<{ read: () => string | null; save: (value: string) => void }>
}>

export type EdraAppProps = Readonly<{
  chrome: AppChrome
  sessions: SessionsPlatform
  assessments: AssessmentPlatform
  services: AppServices
  /** Defaults to this process's `createPlatformAccess()`; tests inject one. */
  access?: PlatformAccess
}>
