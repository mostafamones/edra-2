import { SegmentedControl } from '@expo/ui/community/segmented-control'
import { Button, Capsule, ContextMenu, Divider, Group, Host, Image, Label, Menu, Rectangle, RNHostView, Toggle } from '@expo/ui/swift-ui'
import {
  accessibilityLabel, animation, Animation, background, buttonBorderShape, buttonStyle, disabled, foregroundStyle, frame, glassEffect, menuOrder,
  offset, shapes, tint,
} from '@expo/ui/swift-ui/modifiers'
import { GlassContainer, GlassView, isLiquidGlassAvailable } from 'expo-glass-effect'
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import {
  AccessibilityInfo, Animated, Easing, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme, useWindowDimensions,
  type StyleProp, type ViewStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { type, useColors } from '../../features/sessions/screens/theme.ts'
import type { SegmentedProps } from '../../features/assignments/platform.ts'
import { type GlassButtonProps, type MenuItem, type PillMenuProps } from '../../features/sessions/screens/platform.ts'
import { useBoldText, useReduceMotion } from './boldText.ts'
import { FeatureIcon, featureIconAsset } from './FeatureIcon.tsx'
import type { CapsuleProps, FilterChipProps, PopupProps } from './controlsTypes.ts'
import {
  ICON_READY_FALLBACK_MS, MENU_FADE_RANGE, REPLICA_FADE_RANGE, canBeginMorphOpen, initialMorphPhase, isMorphExpanded,
  isMorphOverlayVisible, nextPhaseOnCloseAnimationEnd, nextPhaseOnDismiss, type MorphPhase,
} from './filterPillMorph.ts'
import { placeMenu, type Rect } from './menuPlacement.ts'

const supportsGlass = isLiquidGlassAvailable()

/** True where genuine Liquid Glass renders (iOS 26+). */
export const glassAvailable = supportsGlass

export function GlassButton({ icon, accessibilityLabel: label, prominent, diameter, onPress }: GlassButtonProps) {
  const accent = useColorScheme() === 'dark' ? '#026630' : '#008236'
  const shape = { width: diameter, height: diameter }
  const glyph = (
    <RNHostView matchContents>
      <FeatureIcon name={icon} size={diameter / 2} color={prominent ? '#FFFFFF' : undefined} />
    </RNHostView>
  )
  if (!onPress) {
    return (
      <Host style={shape}>
        <Group modifiers={[
          frame(shape),
          supportsGlass
            ? glassEffect({ shape: 'circle', glass: { variant: 'regular', interactive: true, tint: prominent ? accent : undefined } })
            : background(prominent ? accent : { type: 'material', material: 'ultraThin' }, shapes.circle()),
        ]}>{glyph}</Group>
      </Host>
    )
  }
  return (
    <Host style={shape}>
      <Button onPress={onPress} modifiers={[
        buttonStyle(supportsGlass ? (prominent ? 'glassProminent' : 'glass') : (prominent ? 'borderedProminent' : 'bordered')),
        buttonBorderShape('circle'),
        tint(accent),
        accessibilityLabel(label),
      ]}>
        <Group modifiers={[frame({ width: diameter * 0.65, height: diameter * 0.65 })]}>{glyph}</Group>
      </Button>
    </Host>
  )
}

export function GlassCapsule({ interactive, tintColor, children, style }: CapsuleProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light'
  if (supportsGlass) {
    return <GlassView isInteractive={interactive} glassEffectStyle="regular" tintColor={tintColor} colorScheme={scheme} style={[styles.capsule, style]}>{children}</GlassView>
  }
  return (
    <View style={[styles.capsule, tintColor ? { backgroundColor: tintColor } : null, style]}>
      {!tintColor && (
        <Host pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Capsule modifiers={[foregroundStyle({ type: 'material', material: 'ultraThin' })]} />
        </Host>
      )}
      {children}
    </View>
  )
}

/** Glass pieces that sit close together merge into one surface (iOS 26); elsewhere this is a plain row container. */
export function GlassGroup({ spacing = 12, style, children }: { spacing?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return supportsGlass ? <GlassContainer spacing={spacing} style={style}>{children}</GlassContainer> : <View style={style}>{children}</View>
}

/** One interactive glass control of a `GlassGroup`; `tintColor` marks the selected one. */
export function GlassItem({ tintColor, style, children }: { tintColor?: string; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light'
  return <GlassView isInteractive glassEffectStyle="regular" tintColor={tintColor} colorScheme={scheme} style={[styles.capsule, style]}>{children}</GlassView>
}

/** A rounded glass panel (iOS 26 glass, a solid card before it); its content draws over it. */
export function GlassSurface({ radius = 24, solid, style, children }: { radius?: number; solid?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const colors = useColors()
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light'
  // `solid`: an opaque card. Glass over busy content, and under a parent whose opacity animates, can render clear.
  if (supportsGlass && !solid) {
    return <GlassView glassEffectStyle="regular" colorScheme={scheme} style={[{ borderRadius: radius }, style]}>{children}</GlassView>
  }
  return (
    <View style={[{ borderRadius: radius, backgroundColor: colors.tile, borderColor: colors.separator, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' }, style]}>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  capsule: { borderRadius: 999 },
  pill: { alignSelf: 'flex-start', maxWidth: '100%' },
  pressed: { opacity: 0.7 },
  hidden: { opacity: 0 },
  pillFace: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: 12, borderRadius: 999, overflow: 'hidden' },
  pillText: { fontWeight: '600', flexShrink: 1 },
  iconOnlyFace: { paddingHorizontal: 11, gap: 5 },
  down: { transform: [{ rotate: '90deg' }] },
  menu: { position: 'absolute', borderRadius: 20, overflow: 'hidden' },
  menuFace: { borderRadius: 20 },
  replica: { position: 'absolute' },
  // Off-screen title measurement: unconstrained width, no height, nothing drawn.
  measureBox: { position: 'absolute', left: 0, top: 0, width: 10000, height: 0, overflow: 'hidden', opacity: 0 },
  measureColumn: { alignSelf: 'flex-start' },
  scroll: { flexShrink: 1 },
  // Rows sit inset with concentric corners (menu radius 20 - 6 inset) so the press highlight never meets the edge.
  menuList: { padding: 6, gap: 2 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 14 },
  itemText: { flex: 1 },
  dimmed: { opacity: 0.4 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 4, marginHorizontal: 10 },
})

function menuActions(items: MenuItem[], bold: boolean): ReactNode[] {
  return items.map((item) => {
    if ('divider' in item) return <Divider key={item.key} />
    if ('submenu' in item) {
      const label = item.icon ? <Label title={item.title} icon={<Image assetName={featureIconAsset(item.icon, bold)} />} /> : item.title
      return <Menu key={item.key} label={label}>{menuActions(item.submenu, bold)}</Menu>
    }
    const title = item.title
    // UIMenu draws the template asset beside the title, as the Swift app's `Label { } icon: { Image(asset) }` did.
    const content = item.icon ? <Label title={title} icon={<Image assetName={featureIconAsset(item.icon, bold)} />} /> : undefined
    if (item.checked !== undefined) {
      return (
        <Toggle key={item.key} label={content ? undefined : title} isOn={item.checked} onIsOnChange={item.onPress}
          modifiers={[disabled(!!item.disabled)]}>{content}</Toggle>
      )
    }
    return (
      <Button key={item.key} label={content ? undefined : title} role={item.destructive ? 'destructive' : 'default'}
        onPress={item.onPress} modifiers={[disabled(!!item.disabled)]}>{content}</Button>
    )
  })
}

export function Popup({ items, disabled: unavailable, accessibilityLabel: label, longPress, style, children }: PopupProps) {
  // A long-press row fills its parent's width. SwiftUI sizes hosted React Native content from its own layout, so a
  // long title would otherwise widen the row past the screen; the measured width is passed down explicitly.
  const [width, setWidth] = useState<number>()
  const content = <View style={longPress && width !== undefined ? { width } : undefined}>{children}</View>
  const trigger = <RNHostView matchContents={{ vertical: true, horizontal: !longPress && !!style }}>{content}</RNHostView>
  const bold = useBoldText()
  const actions = menuActions(items, bold)
  if (longPress) {
    return (
      <View style={style} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {width !== undefined && (
          <Host matchContents={{ vertical: true, horizontal: false }} style={{ width }}>
            <ContextMenu>
              <ContextMenu.Trigger>{trigger}</ContextMenu.Trigger>
              <ContextMenu.Items>{actions}</ContextMenu.Items>
            </ContextMenu>
          </Host>
        )}
      </View>
    )
  }
  return (
    <Host matchContents={{ vertical: true, horizontal: !!style }} style={style}>
      <Menu label={trigger} modifiers={[menuOrder('fixed'), disabled(!!unavailable), ...(label ? [accessibilityLabel(label)] : [])]}>
        {actions}
      </Menu>
    </Host>
  )
}

/**
 * The selection pill draws its trigger in React Native (Hugeicons bitmaps beside the title) on genuine glass, and
 * opens an anchored popup over it, so the popup covers the pill rather than sitting beside it. SwiftUI's menu flattened the label and dropped both glyphs on device.
 * On iOS 26 one SwiftUI glass shape grows from the pill into the popup and back, standing in for the system menu morph.
 * The open and close handoffs are phased (`filterPillMorph.ts`) so exactly one glass surface shows at any moment.
 */
export function Pill({ title, accessibilityLabel: label, items, icon, deferSelection, iconOnly, height, bare, fitTitles }: PillMenuProps) {
  const reduceMotion = useReduceMotion()
  const trigger = useRef<ComponentRef<typeof View>>(null)
  const opened = useRef(0)
  const [menu, setMenu] = useState<{ id: number; anchor: Rect; covered: boolean; morph: boolean }>()
  // fitTitles: the widest choice title, measured off-screen, so the popup opens at its final width.
  const [titleWidth, setTitleWidth] = useState(0)
  const actions = items.filter((item): item is Extract<MenuItem, { title: string; onPress: () => void }> => !('divider' in item) && !('submenu' in item))
  const open = () => {
    if (menu || !items.length) return
    trigger.current?.measureInWindow((x, y, width, height) => {
      if (width <= 0 || height <= 0) return
      // The trigger stays visible until the modal is presented, measured and its icons decoded.
      setMenu((current) => current ?? { id: ++opened.current, anchor: { x, y, width, height }, covered: false, morph: supportsGlass && !reduceMotion })
    })
  }
  // Late callbacks from an earlier popup carry its id, so they cannot hide or close a newer one.
  const cover = (id: number, covered: boolean) =>
    setMenu((current) => current?.id !== id || current.covered === covered ? current : { ...current, covered })
  const settle = (id: number) => setMenu((current) => current?.id !== id ? current : undefined)
  // A picker choice applies on press, so the hidden trigger resizes while the popup closes: remeasure it so the glass
  // closes into the new value's pill instead of the old one.
  const menuId = menu?.id
  const remeasure = (id: number) => trigger.current?.measureInWindow((x, y, width, height) => {
    if (width <= 0 || height <= 0) return
    setMenu((current) => {
      if (current?.id !== id) return current
      const { anchor } = current
      if (anchor.x === x && anchor.y === y && anchor.width === width && anchor.height === height) return current
      return { ...current, anchor: { x, y, width, height } }
    })
  })
  useEffect(() => {
    if (menuId === undefined) return
    const frameId = requestAnimationFrame(() => remeasure(menuId))
    return () => cancelAnimationFrame(frameId)
  }, [title, icon]) // Only a new face changes the trigger's size; the menu id is read for the current popup.
  // Presenting the popup ends text editing, so a trigger above the keyboard (a composer's attach button) moves down:
  // follow it once the keyboard has settled.
  useEffect(() => {
    if (menuId === undefined) return
    const subs = (['keyboardDidHide', 'keyboardDidShow'] as const).map((event) => Keyboard.addListener(event, () => remeasure(menuId)))
    return () => subs.forEach((sub) => sub.remove())
  }, [menuId]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Pressable ref={trigger} collapsable={false} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: !!menu }}
        hitSlop={4} onPress={open} style={({ pressed }) => [styles.pill, !supportsGlass && pressed && styles.pressed, menu?.covered && styles.hidden]}>
        <GlassCapsule style={[styles.pillFace, height !== undefined && { height, minHeight: height }, iconOnly && styles.iconOnlyFace,
          bare && { width: height ?? 32, paddingHorizontal: 0, justifyContent: 'center' }]}>
          <PillFace icon={icon} title={title} iconOnly={iconOnly} bare={bare} />
        </GlassCapsule>
        {fitTitles && (
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.measureBox}>
            <View style={styles.measureColumn} onLayout={(e) => setTitleWidth(Math.ceil(e.nativeEvent.layout.width))}>
              {actions.map((item) => <Text key={item.key} numberOfLines={1} style={type.body}>{item.title}</Text>)}
            </View>
          </View>
        )}
      </Pressable>
      {menu && (
        <AnchoredMenu key={menu.id} anchor={menu.anchor} items={items} label={label} deferSelection={deferSelection}
          minWidth={fitTitles && titleWidth ? titleWidth + menuChrome(actions.some((item) => !!item.icon)) : undefined}
          face={menu.morph ? { icon, title, iconOnly, bare } : undefined}
          onCover={() => cover(menu.id, true)} onUncover={() => cover(menu.id, false)}
          onClosed={(action) => {
            if (menu.id !== opened.current) return
            settle(menu.id)
            action?.()
          }} />
      )}
    </>
  )
}

type FaceSpec = Pick<PillMenuProps, 'icon' | 'title' | 'iconOnly' | 'bare'>

function PillFace({ icon, title, iconOnly, bare, onLeadingReady, onChevronReady }: FaceSpec & { onLeadingReady?: () => void; onChevronReady?: () => void }) {
  const colors = useColors()
  return (
    <>
      {icon !== undefined && <FeatureIcon name={icon} size={bare ? 22 : iconOnly ? 20 : 18} onLoadEnd={onLeadingReady} />}
      {!iconOnly && <Text numberOfLines={1} style={[type.subheadline, styles.pillText, { color: colors.label }]}>{title}</Text>}
      {!bare && <View style={styles.down}><FeatureIcon name="chevron-right" size={12} color={colors.secondary} onLoadEnd={onChevronReady} /></View>}
    </>
  )
}

/** A menu's width around its widest title: list and row padding, the tick and, with icons, an icon column. */
function menuChrome(icons: boolean) {
  return 6 * 2 + 10 * 2 + 10 + 18 + (icons ? 20 + 10 : 0) + 2
}

type AnchoredMenuProps = {
  anchor: Rect
  minWidth?: number
  items: MenuItem[]
  label: string
  /** Present when the glass morphs: the popup redraws the pill here while the hidden trigger is covered. */
  face?: FaceSpec
  onCover(): void
  onUncover(): void
  onClosed(action?: () => void): void
  deferSelection?: boolean
}

function AnchoredMenu({ anchor, minWidth, items, label, face, onCover, onUncover, onClosed, deferSelection }: AnchoredMenuProps) {
  const morph = face !== undefined
  const colors = useColors()
  const window = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const selected = useRef<ComponentRef<typeof View>>(null)
  const [shown, setShown] = useState(false)
  const [rect, setRect] = useState<Rect>()
  const [leadingReady, setLeadingReady] = useState(!face || face.icon === undefined)
  const [chevronReady, setChevronReady] = useState(!face || !!face.bare)
  const [phase, setPhase] = useState<MorphPhase>(() => initialMorphPhase(morph))
  const [visible, setVisible] = useState(true)
  const done = useRef(false)
  const closed = useRef(false)
  const focused = useRef(false)
  const pendingAction = useRef<() => void>(undefined)
  const onCoverRef = useRef(onCover)
  onCoverRef.current = onCover
  const onUncoverRef = useRef(onUncover)
  onUncoverRef.current = onUncover
  const onClosedRef = useRef(onClosed)
  onClosedRef.current = onClosed
  const progress = useRef(new Animated.Value(morph ? 0 : 1)).current
  // Linear-style open (matches the navbar More menu): squeeze the pill toward its center, then spring into the menu.
  const [squeezing, setSqueezing] = useState(false)
  const replicaScale = useRef(new Animated.Value(1)).current
  const contentSpring = useRef(new Animated.Value(morph ? 0 : 1)).current
  const iconsReady = leadingReady && chevronReady
  const expanded = isMorphExpanded(morph, phase) && !squeezing
  const overlayVisible = isMorphOverlayVisible(morph, phase)

  const finishClosed = () => {
    if (closed.current) return
    closed.current = true
    const action = pendingAction.current
    pendingAction.current = undefined
    onClosedRef.current(action)
  }
  const dismiss = (action?: () => void) => {
    if (done.current) return
    done.current = true
    pendingAction.current = action
    const next = nextPhaseOnDismiss(morph, phase)
    setPhase(next)
    if (next === 'dismissed') setVisible(false)
  }

  // An icon whose load callback never fires must not hold the popup shut.
  useEffect(() => {
    if (phase !== 'preparing' || !shown || rect === undefined || iconsReady) return
    const timer = setTimeout(() => { setLeadingReady(true); setChevronReady(true) }, ICON_READY_FALLBACK_MS)
    return () => clearTimeout(timer)
  }, [phase, shown, rect, iconsReady])
  useEffect(() => {
    if (!canBeginMorphOpen(phase, shown, rect !== undefined, iconsReady)) return
    // Swap trigger visibility and overlay visibility in the same commit before expanding.
    onCoverRef.current()
    setSqueezing(true)
    setPhase('open')
  }, [phase, shown, rect, iconsReady])
  useEffect(() => {
    if (phase !== 'open' || !squeezing) return
    const anim = Animated.timing(replicaScale, { toValue: SQUEEZE_WIDTH, duration: SQUEEZE_MS, easing: OPEN_EASING, useNativeDriver: true })
    anim.start()
    const timer = setTimeout(() => setSqueezing(false), SQUEEZE_MS)
    return () => {
      clearTimeout(timer)
      anim.stop()
    }
  }, [phase, squeezing, replicaScale])
  useEffect(() => {
    if (focused.current || !shown || phase !== 'open' || !selected.current) return
    focused.current = true
    AccessibilityInfo.sendAccessibilityEvent(selected.current, 'focus')
  }, [shown, phase])
  useEffect(() => {
    if (!morph || (phase !== 'open' && phase !== 'closing') || squeezing) return
    const closing = phase === 'closing'
    // The SwiftUI spring below runs on its own; these native-driven values swap the pill and menu contents.
    const fade = Animated.timing(progress, { toValue: closing ? 0 : 1, duration: closing ? PILL_CLOSE_MS : PILL_FADE_MS, easing: closing ? CLOSE_EASING : OPEN_EASING, useNativeDriver: true })
    const anim = closing
      ? Animated.parallel([fade, Animated.timing(replicaScale, { toValue: 1, duration: PILL_CLOSE_MS, easing: CLOSE_EASING, useNativeDriver: true })])
      : Animated.parallel([fade, Animated.spring(contentSpring, { toValue: 1, ...CONTENT_SPRING, useNativeDriver: true })])
    anim.start(({ finished }) => {
      if (nextPhaseOnCloseAnimationEnd(phase, finished) === 'handoff') {
        // Uncover the trigger and hide the overlay in the same commit so two glass surfaces never stack.
        onUncoverRef.current()
        setPhase('handoff')
      }
    })
    return () => anim.stop()
  }, [morph, phase, squeezing, progress, replicaScale, contentSpring])
  useEffect(() => {
    if (phase !== 'handoff') return
    const frame = requestAnimationFrame(() => setVisible(false))
    return () => cancelAnimationFrame(frame)
  }, [phase])
  // `onDismiss` can be skipped by UIKit; settle anyway once the modal is gone.
  useEffect(() => {
    if (visible || shown) return
    const timer = setTimeout(finishClosed, 100)
    return () => clearTimeout(timer)
  }, [visible, shown])
  // A rotation or resize moves the trigger, so the stored anchor is stale: close instead of pointing elsewhere.
  const size = useRef(window)
  useEffect(() => {
    if (size.current.width !== window.width || size.current.height !== window.height) dismiss()
  }, [window]) // Only a size change matters; dismiss is idempotent.
  const keyboard = Keyboard.isVisible() ? Keyboard.metrics() : undefined
  const floor = Math.min(window.height - insets.bottom, keyboard?.screenY ?? Infinity)
  const place = placeMenu(anchor, window, insets.top, floor, minWidth)
  const squeezed: Rect = {
    x: anchor.x + (anchor.width * (1 - SQUEEZE_WIDTH)) / 2,
    y: anchor.y + (anchor.height * (1 - SQUEEZE_HEIGHT)) / 2,
    width: anchor.width * SQUEEZE_WIDTH,
    height: anchor.height * SQUEEZE_HEIGHT,
  }
  const glass = expanded && rect ? rect : squeezing ? squeezed : anchor
  const glassStage = expanded ? 2 : squeezing ? 1 : 0
  const glassAnimation = squeezing
    ? Animation.snappy({ duration: SQUEEZE_MS / 1000, extraBounce: 0 })
    : phase === 'closing'
      ? Animation.snappy({ duration: PILL_CLOSE_MS / 1000, extraBounce: 0.08 })
      : Animation.spring({ duration: GLASS_OPEN_MS / 1000, bounce: GLASS_OPEN_BOUNCE })
  const opensDown = 'top' in place
  return (
    <Modal transparent visible={visible} animationType={morph ? 'none' : 'fade'} onRequestClose={() => dismiss()}
      // Academy selection can present a confirmation alert, so the action waits until UIKit has dismissed this modal.
      onDismiss={finishClosed}
      onShow={() => setShown(true)}>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={() => dismiss()} />
      <View collapsable={false} pointerEvents={phase === 'open' ? 'box-none' : 'none'} style={[StyleSheet.absoluteFill, !overlayVisible && styles.hidden]}>
        {morph && (
          <Host pointerEvents="none" ignoreSafeArea="all" style={StyleSheet.absoluteFill}>
            <Rectangle modifiers={[
              foregroundStyle('transparent'),
              frame({ width: glass.width, height: glass.height }),
              glassEffect({ glass: { variant: 'regular' }, shape: 'roundedRectangle', cornerRadius: expanded ? RADIUS : glass.height / 2 }),
              offset({ x: glass.x, y: glass.y }),
              frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
              // Keyed on the target size too, so a pill resized by an applied choice animates instead of jumping.
              animation(glassAnimation, glassStage * 100000 + Math.round(glass.width)),
            ]} />
          </Host>
        )}
        {morph && face && (
          <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            style={[styles.pillFace, styles.replica, {
              left: anchor.x, top: anchor.y, width: anchor.width, height: anchor.height,
              ...(face.bare ? { paddingHorizontal: 0, justifyContent: 'center' as const } : null),
              opacity: progress.interpolate({ inputRange: [...REPLICA_FADE_RANGE], outputRange: [1, 0], extrapolate: 'clamp' }),
              transform: [{ scale: replicaScale }],
            }]}>
            <PillFace icon={face.icon} title={face.title} iconOnly={face.iconOnly} bare={face.bare} onLeadingReady={() => setLeadingReady(true)} onChevronReady={() => setChevronReady(true)} />
          </Animated.View>
        )}
        <Animated.View accessibilityViewIsModal accessibilityLabel={label} onAccessibilityEscape={() => dismiss()}
          onLayout={morph ? (event) => {
            const next = event.nativeEvent.layout
            if (next.width <= 0 || next.height <= 0) return
            setRect((prev) => prev && prev.x === next.x && prev.y === next.y && prev.width === next.width && prev.height === next.height ? prev : next)
          } : undefined}
          style={[styles.menu, place,
            morph && {
              opacity: progress.interpolate({ inputRange: [...MENU_FADE_RANGE], outputRange: [0, 1], extrapolate: 'clamp' }),
              // Spring out of the pill's center edge so the rows overshoot with the glass.
              transformOrigin: [anchor.x + anchor.width / 2 - place.left, opensDown ? 0 : '100%', 0],
              transform: [
                { translateY: contentSpring.interpolate({ inputRange: [0, 1], outputRange: [opensDown ? -16 : 16, 0] }) },
                { scale: contentSpring.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
              ],
            }]}>
          {!morph && (supportsGlass
            ? <GlassView glassEffectStyle="regular" style={[StyleSheet.absoluteFill, styles.menuFace]} />
            : <View style={[StyleSheet.absoluteFill, styles.menuFace, { backgroundColor: colors.tile, borderColor: colors.separator, borderWidth: StyleSheet.hairlineWidth }]} />)}
          <ScrollView bounces={false} style={styles.scroll} contentContainerStyle={styles.menuList}>
            {items.map((item) => {
              if ('divider' in item) return <View key={item.key} style={[styles.divider, { backgroundColor: colors.separator }]} />
              if ('submenu' in item) return null
              const tint = item.destructive ? colors.red : colors.label
              return (
                <Pressable key={item.key} ref={item.checked ? selected : undefined} accessibilityRole="menuitem"
                  accessibilityLabel={item.title} accessibilityState={{ selected: !!item.checked, disabled: !!item.disabled }}
                  disabled={item.disabled} onPress={() => {
                    // Picker choices apply at once so the pill closes into the new value; other actions wait for the close.
                    if (morph && item.checked !== undefined && !deferSelection) {
                      item.onPress()
                      dismiss()
                    } else {
                      dismiss(item.onPress)
                    }
                  }}
                  style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.fill }, item.disabled && styles.dimmed]}>
                  {item.icon && <FeatureIcon name={item.icon} size={20} color={tint} />}
                  <Text numberOfLines={2} style={[type.body, styles.itemText, { color: tint }]}>{item.title}</Text>
                  {item.checked && <FeatureIcon name="tick-02" size={18} color={colors.label} />}
                </Pressable>
              )
            })}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  )
}

const OPEN_EASING = Easing.out(Easing.quad)
const CLOSE_EASING = Easing.out(Easing.cubic)
const RADIUS = 20
// Pills are small, so their morph runs much quicker than the navbar More menu while keeping the same bounce.
const SQUEEZE_MS = 40
const SQUEEZE_WIDTH = 0.72
const SQUEEZE_HEIGHT = 0.86
const GLASS_OPEN_MS = 260
const GLASS_OPEN_BOUNCE = 0.28
const PILL_FADE_MS = 160
const PILL_CLOSE_MS = 190
// RN spring equivalent of SwiftUI spring(duration: 0.26, bounce: 0.28) so the content overshoots with the glass.
const CONTENT_SPRING = { stiffness: 584, damping: 34.8, mass: 1 }

/** Liquid Glass filter chip: a toggle on genuine glass, tinted green when selected (iOS 26; material before). */
export function FilterChip({ label, selected, onPress, accessibilityLabel }: FilterChipProps) {
  const colors = useColors()
  const accent = useColorScheme() === 'dark' ? '#026630' : '#008236'
  const fg = selected ? '#FFFFFF' : colors.label
  return (
    <GlassCapsule interactive tintColor={selected ? accent : undefined} style={styles.pill}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={{ selected }}
        hitSlop={4} style={({ pressed }) => [styles.pillFace, !supportsGlass && pressed && styles.pressed]}>
        <Text numberOfLines={1} style={[type.subheadline, styles.pillText, { color: fg }]}>{label}</Text>
      </Pressable>
    </GlassCapsule>
  )
}

export function Segmented({ values, selectedIndex, onChange, accessibilityLabel }: SegmentedProps) {
  return <SegmentedControl values={[...values]} selectedIndex={selectedIndex} accessibilityLabel={accessibilityLabel}
    onChange={({ nativeEvent }) => onChange(nativeEvent.selectedSegmentIndex)} />
}
