import type { ComponentType, ReactNode } from 'react'
import type { ColorValue, StyleProp, ViewStyle } from 'react-native'

// The narrow presentation contract the sessions screens render through. Screens own layout, state and
// copy; the app foundation injects native chrome (stack headers, tabs, sheets, menus, Liquid Glass,
// Hugeicons assets and the camera). `corePlatform` is a React Native-core fallback for development.

/** Bundled Hugeicons assets these screens use (names match the iOS asset catalog, stroke 1.5). */
export type IconName =
  | 'hugeicons-add-01'
  | 'hugeicons-tick-02'
  | 'hugeicons-chevron-right'
  | 'hugeicons-user-x'
  | 'hugeicons-user-add-01'
  | 'hugeicons-clock-01'
  | 'hugeicons-scan'
  | 'hugeicons-more-horizontal'
  | (string & {}) // academy icons come from the academy record

export interface IconProps {
  name: IconName
  size?: number
  color?: string
}

/** A navigation-bar button. iOS: system bar item (glass on iOS 26); Android: top app bar action. */
export interface BarItem {
  title: string
  /** Shown instead of the title when set; `title` stays the accessibility label. */
  icon?: IconName
  /** Optional when `menu` is set: the item then opens its menu instead. */
  onPress?(): void
  /** A pull-down menu (iOS UIMenu on the bar button; Android dropdown); dividers start a new section. */
  menu?: MenuItem[]
  disabled?: boolean
  /** Replaces the item with a spinner (e.g. while finalizing). */
  busy?: boolean
  /** `cancel` → cancellationAction (leading); `confirm` → confirmationAction (trailing, bold). */
  role?: 'cancel' | 'confirm'
}

/** `.searchable` on iOS, a search field in the top app bar on Android. */
export interface SearchBar {
  value: string
  onChange(text: string): void
  onSubmit?(): void
  placeholder: string
  /** iOS `.navigationBarDrawer(displayMode: .always)`. */
  alwaysVisible?: boolean
}

/**
 * The bar of the screen it is rendered in: a pushed route's native-stack header, or the nav bar inside a
 * sheet. Inline title display. A foundation implementation may call `navigation.setOptions` and render null.
 */
export interface HeaderProps {
  title: string
  /** Pushed routes: a custom title (a portrait with the name); `title` stays the accessible screen title. */
  titleView?: ReactNode
  /** A secondary line under the title (whose record the sheet or page shows), one line, truncated. */
  subtitle?: string
  leading?: BarItem
  trailing?: BarItem
  /** Pushed routes: a second button just before `trailing` (iOS groups both in one bar capsule). */
  secondary?: BarItem
  search?: SearchBar
}

/** Modal presentation. Children render their own `Header` and are mounted only while presented. */
export interface SheetProps {
  visible: boolean
  /** Called after any dismissal: swipe, back button, or the parent setting `visible` false. */
  onDismiss(): void
  /** `medium` = iOS `.presentationDetents([.medium])`, or an explicit height/fraction detent. Default large page sheet. */
  detent?: 'medium' | 'large' | { height: number } | { fraction: number }
  /** iOS `.fullScreenCover`. */
  fullScreen?: boolean
  /** iOS `.interactiveDismissDisabled`; Android back is ignored too. */
  dismissDisabled?: boolean
  /** The whole presentation's fill (bar, body and bottom inset); defaults to the plain page background. */
  background?: ColorValue
  children: ReactNode
}

export type MenuItem =
  | {
      key: string
      title: string
      icon?: IconName
      onPress(): void
      destructive?: boolean
      disabled?: boolean
      /** Toggle/picker state: iOS checkmark, Android checkable item. */
      checked?: boolean
    }
  | { key: string; divider: true }
  /** A nested menu (iOS submenu; Android lists its items inline after a divider). */
  | { key: string; title: string; icon?: IconName; submenu: MenuItem[] }

/** Submenus inlined after a divider, for menus that cannot nest (Android, the anchored pill menu). */
export function flattenMenu(items: readonly MenuItem[]): Exclude<MenuItem, { submenu: MenuItem[] }>[] {
  return items.flatMap((item) => ('submenu' in item ? [{ key: `${item.key}:divider`, divider: true as const }, ...flattenMenu(item.submenu)] : [item]))
}

/** iOS `Menu` (UIMenu, `.menuOrder(.fixed)`); Android popup menu. `children` is the trigger's appearance. */
export interface MenuProps {
  items: MenuItem[]
  accessibilityLabel: string
  disabled?: boolean
  children: ReactNode
  style?: StyleProp<ViewStyle>
}

/**
 * Selection pill: the current choice and a down chevron opening a menu that ticks it. iOS: glass capsule (material
 * before iOS 26) with an anchored popup; Android: filled capsule with a popup.
 */
export interface PillMenuProps {
  title: string
  accessibilityLabel: string
  items: MenuItem[]
  /** Leading bundled Hugeicon, such as the academy's. */
  icon?: IconName
  /**
   * Run a checked (picker) item's action only after the popup has closed. By default iOS applies picker choices on
   * press so the pill closes into the new value; set this when the action may present an alert or confirmation.
   */
  deferSelection?: boolean
  /** Shows only the leading icon and the chevron (the title stays the accessible name), e.g. in a page's top bar. */
  iconOnly?: boolean
  /** Fixed height, matching neighbouring glass buttons. */
  height?: number
  /** With `iconOnly`: a round button (width = height) without the chevron, e.g. a composer's attach button. */
  bare?: boolean
  /** The popup widens (within the screen) so every choice's title fits on one line, e.g. long group names. */
  fitTitles?: boolean
}

/** Circle button. iOS 26: `.glass`/`.glassProminent`; earlier iOS: bordered(Prominent) circle; Android: no glass. */
export interface GlassButtonProps {
  icon: IconName
  accessibilityLabel: string
  /** Absent when the button is a `Menu` trigger. */
  onPress?(): void
  prominent?: boolean
  /** Visible circle diameter. */
  diameter: number
}

export interface DialogAction {
  title: string
  role?: 'default' | 'cancel' | 'destructive'
  onPress?(): void
}

/** `alert` = UIAlertController alert / Android AlertDialog; `actionSheet` = SwiftUI confirmationDialog. */
export interface Dialog {
  style: 'alert' | 'actionSheet'
  title: string
  message?: string
  actions: DialogAction[]
  /** Dismissed without choosing an action (Android back/outside tap, iPad popover tap-out). */
  onDismiss?(): void
}

export interface CameraProps {
  /** Every frame's visible barcode payloads (empty when none). */
  onCodes(codes: string[]): void
  style?: StyleProp<ViewStyle>
}

export interface SessionsPlatform {
  Icon: ComponentType<IconProps>
  Header: ComponentType<HeaderProps>
  Sheet: ComponentType<SheetProps>
  Menu: ComponentType<MenuProps>
  PillMenu: ComponentType<PillMenuProps>
  GlassButton: ComponentType<GlassButtonProps>
  /** Live preview with native torch/zoom controls (`CameraControls`) and pinch zoom over it. */
  Camera: ComponentType<CameraProps>
  present(dialog: Dialog): void
  requestCameraAccess(): Promise<'granted' | 'denied'>
  openSettings(): void
  /** True while the screen is the visible route (`useIsFocused`). Drives the attendance auto-refresh. */
  useIsFocused(): boolean
  /** Bottom safe-area inset of the current presentation, plus the tab bar on tab routes (floating button, sheet footers). */
  useBottomInset(): number
  /**
   * Android Back for the screen's own routes (true when handled). Inside a full-screen cover, which receives Back
   * itself, the cover forwards it here; without it, screens fall back to a `BackHandler` listener.
   */
  useBackHandler?(handler: () => boolean): void
}
