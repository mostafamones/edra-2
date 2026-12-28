import { Button, Host, RNHostView } from '@expo/ui/swift-ui'
import { accessibilityLabel, buttonStyle, disabled, font } from '@expo/ui/swift-ui/modifiers'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Animated, Easing, Modal, PanResponder, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import type { BarItem, HeaderProps } from '../../features/sessions/screens/platform.ts'
import { useReduceMotion } from './boldText.ts'
import { FeatureIcon } from './FeatureIcon.tsx'
import { SheetContent } from './FullScreen.tsx'
import { HALF_SHEET_EDGE_TRIM, HalfSheetEdgeContext } from './halfSheetEdge.ts'
import { SheetBarContext, SheetSubtitleContext, type FeatureSheetProps } from './sheetTypes.ts'

/** Share of the screen a half sheet covers. */
const HALF = 0.65
const CORNER = 32
/** Grabber plus bar: where the sheet's own bar ends and its content begins. */
const BAR_TOP = 14
const BAR_HEIGHT = 44
const CONTENT_TOP = BAR_TOP + BAR_HEIGHT + 6
/** Side room around the bar buttons and, added to the pages' own padding, around the content. */
const SIDE = 24
const CONTENT_SIDE = 8
/** Pages scroll under the bar: their content starts below it and their soft edge sits beneath it. */
const UNDER_BAR = { top: CONTENT_TOP, edge: CONTENT_TOP - HALF_SHEET_EDGE_TRIM }
/** Space between the content and the home indicator. */
const BOTTOM_ROOM = 24
/** A downward drag past this share of the sheet, or a quick flick, dismisses it. */
const DISMISS_SHARE = 0.25
const DISMISS_VELOCITY = 1

/**
 * A half-height sheet attached to the bottom and side edges of the screen. iOS 26 floats every system sheet below full
 * height inset from the edges, so medium sheets are drawn here instead: a dimmed backdrop, a panel that slides up,
 * drag down or tap outside to dismiss, and its own bar fed by the content's `Header` and `SheetIdentity`.
 */
export function HalfSheet({ visible, children, onDismiss, dismissDisabled, notifyOnClose, background }: FeatureSheetProps) {
  const theme = useTheme()
  const surface = background ?? theme.canvas
  const { height: screen } = useWindowDimensions()
  const height = Math.round(screen * HALF)
  const reduceMotion = useReduceMotion()
  const [mounted, setMounted] = useState(visible)
  const [bar, setBar] = useState<HeaderProps>()
  const [identity, setIdentity] = useState<string>()
  const offset = useRef(new Animated.Value(height)).current
  const userDismissed = useRef(false)
  /** Runs once the modal has left the screen, so a sheet opened next never presents over a dismissing one. */
  const afterClose = useRef<(() => void) | null>(null)
  const latest = useRef({ onDismiss, notifyOnClose, dismissDisabled, height, reduceMotion })
  latest.current = { onDismiss, notifyOnClose, dismissDisabled, height, reduceMotion }

  const show = () => {
    if (latest.current.reduceMotion) {
      Animated.timing(offset, { toValue: 0, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }).start()
      return
    }
    Animated.spring(offset, { toValue: 0, stiffness: 320, damping: 34, mass: 1, useNativeDriver: true }).start()
  }
  const hide = (user: boolean) => {
    userDismissed.current = user
    Animated.timing(offset, {
      toValue: latest.current.height, duration: latest.current.reduceMotion ? 160 : 260,
      easing: Easing.in(Easing.quad), useNativeDriver: true,
    }).start(({ finished }) => {
      if (!finished) return
      const { onDismiss: dismiss, notifyOnClose: notify } = latest.current
      afterClose.current = userDismissed.current || notify ? dismiss : null
      userDismissed.current = false
      setMounted(false)
    })
  }

  useEffect(() => {
    if (visible) {
      offset.setValue(latest.current.height)
      setMounted(true)
      show()
    } else if (mounted) {
      hide(false)
    }
    // Presentation follows `visible` only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  const drag = useMemo(() => PanResponder.create({
    // Capture phase: a vertical drag that starts on the grabber or bar (even on a bar button) moves the sheet.
    onMoveShouldSetPanResponderCapture: (_, { dy, dx }) => !latest.current.dismissDisabled && Math.abs(dy) > 4 && Math.abs(dy) > Math.abs(dx),
    onMoveShouldSetPanResponder: (_, { dy, dx }) => !latest.current.dismissDisabled && Math.abs(dy) > 4 && Math.abs(dy) > Math.abs(dx),
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_, { dy }) => offset.setValue(dy > 0 ? dy : dy / 4),
    onPanResponderRelease: (_, { dy, vy }) => {
      if (dy > latest.current.height * DISMISS_SHARE || vy > DISMISS_VELOCITY) hide(true)
      else show()
    },
    onPanResponderTerminate: () => show(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [offset])

  const dismissByUser = () => {
    if (!latest.current.dismissDisabled) hide(true)
  }
  const backdrop = offset.interpolate({ inputRange: [0, height], outputRange: [1, 0], extrapolate: 'clamp' })

  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent onRequestClose={dismissByUser}
      onDismiss={() => {
        const pending = afterClose.current
        afterClose.current = null
        pending?.()
      }}>
      <SafeAreaProvider>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdrop }]}>
          <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Close" accessibilityRole="button" onPress={dismissByUser} />
        </Animated.View>
        <Animated.View accessibilityViewIsModal
          style={[styles.panel, { height, backgroundColor: surface, transform: [{ translateY: offset }] }]}>
          <SheetBody>
            <SheetBarContext.Provider value={setBar}>
              <SheetSubtitleContext.Provider value={setIdentity}>
                <HalfSheetEdgeContext.Provider value={UNDER_BAR}>
                  <SheetContent>{mounted && children}</SheetContent>
                </HalfSheetEdgeContext.Provider>
              </SheetSubtitleContext.Provider>
            </SheetBarContext.Provider>
          </SheetBody>
          <View style={styles.chrome} {...drag.panHandlers}>
            <View style={[styles.grabber, { backgroundColor: theme.muted }]} />
            <HalfSheetBar bar={bar} subtitle={bar?.subtitle || identity} />
          </View>
        </Animated.View>
      </SafeAreaProvider>
    </Modal>
  )
}

/**
 * Content below the bar, with extra side room, down to the screen's bottom edge. Pages read no top inset and, as their
 * bottom inset, the home indicator plus `BOTTOM_ROOM`: they pad their scroll content by it, so it scrolls clear.
 */
function SheetBody({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets()
  const pageInsets = useMemo(() => ({ ...insets, top: 0, bottom: insets.bottom + BOTTOM_ROOM }), [insets])
  return (
    <SafeAreaInsetsContext.Provider value={pageInsets}>
      <View style={styles.body}>{children}</View>
    </SafeAreaInsetsContext.Provider>
  )
}

function HalfSheetBar({ bar, subtitle }: { bar?: HeaderProps; subtitle?: string }) {
  const theme = useTheme()
  const title = bar?.title ?? ''
  return (
    <View style={styles.bar}>
      <View pointerEvents="none" style={styles.titles} accessible accessibilityRole="header"
        accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}>
        <Text variant="title" numberOfLines={1}>{title}</Text>
        {!!subtitle && <Text variant="caption" color={theme.muted} numberOfLines={1}>{subtitle}</Text>}
      </View>
      <View style={styles.slot}>{bar?.leading && <BarButton item={bar.leading} />}</View>
      <View style={styles.slot}>{bar?.trailing && <BarButton item={bar.trailing} />}</View>
    </View>
  )
}

/** System glass bar buttons, as the native sheet bar's: text, or the system back/close glyphs, or a catalog icon. */
function BarButton({ item }: { item: BarItem }) {
  const modifiers = [buttonStyle('glass'), accessibilityLabel(item.title), disabled(!!item.disabled || !!item.busy)]
  const onPress = item.onPress ?? (() => {})
  const back = item.icon === 'chevron-left' || item.icon === 'hugeicons-chevron-left'
  const close = item.icon === 'cancel-01' || item.icon === 'hugeicons-cancel-01'
  return (
    <Host matchContents>
      {back || close ? (
        <Button label={item.title} systemImage={back ? 'chevron.backward' : 'xmark'} onPress={onPress} modifiers={modifiers} />
      ) : item.icon ? (
        <Button onPress={onPress} modifiers={modifiers}>
          <RNHostView matchContents><FeatureIcon name={item.icon} size={20} /></RNHostView>
        </Button>
      ) : (
        <Button label={item.title} onPress={onPress}
          modifiers={[...modifiers, ...(item.role === 'confirm' ? [font({ textStyle: 'body', weight: 'semibold' })] : [])]} />
      )}
    </Host>
  )
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0,0,0,0.4)' },
  panel: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    borderTopLeftRadius: CORNER, borderTopRightRadius: CORNER, overflow: 'hidden', borderCurve: 'continuous',
  },
  body: { flex: 1, paddingHorizontal: CONTENT_SIDE },
  chrome: { position: 'absolute', top: 0, left: 0, right: 0, height: CONTENT_TOP },
  grabber: { alignSelf: 'center', marginTop: 5, width: 36, height: 5, borderRadius: 2.5, opacity: 0.5 },
  bar: {
    position: 'absolute', top: BAR_TOP, left: SIDE, right: SIDE, height: BAR_HEIGHT,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  titles: { position: 'absolute', left: 88, right: 88, alignItems: 'center' },
  slot: { minWidth: 44, height: BAR_HEIGHT, justifyContent: 'center' },
})
