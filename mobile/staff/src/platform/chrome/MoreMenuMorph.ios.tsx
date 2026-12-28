import { setMoreMenuOpen } from '../../chrome/navState.ts'
import { Host, Rectangle } from '@expo/ui/swift-ui'
import { animation, Animation, foregroundStyle, frame, glassEffect, offset } from '@expo/ui/swift-ui/modifiers'
import { isLiquidGlassAvailable } from 'expo-glass-effect'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, Easing, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useColors } from '../../features/sessions/screens/theme.ts'
import { useReduceMotion } from './boldText.ts'
import type { Rect } from './menuPlacement.ts'

const supportsGlass = isLiquidGlassAvailable()
// Linear-style open: the capsule first squeezes toward its center (icons collapse to dots), then a springy
// blob grows out of that center into the menu with a visible overshoot.
const SQUEEZE_MS = 65
const SQUEEZE_WIDTH = 0.72
const SQUEEZE_HEIGHT = 0.86
const GLASS_OPEN_MS = 420
const GLASS_OPEN_BOUNCE = 0.28
const GLASS_CLOSE_MS = 260
const STAGGER_DELAY_MS = 60
const OPEN_MS = 340
// RN spring equivalent of SwiftUI spring(duration: 0.42, bounce: 0.28) so the content overshoots with the glass.
const CONTENT_SPRING = { stiffness: 224, damping: 21.5, mass: 1 }
const CLOSE_FADE_MS = 90
const OPEN_EASING = Easing.out(Easing.cubic)
const CLOSE_EASING = Easing.out(Easing.quad)
const RADIUS = 30

export type MoreMenuMorphProps = Readonly<{
  anchor: Rect
  label: string
  /** Replica of the navbar's inner icons, crossfaded at the anchor rect so the capsule is never blank mid-morph. */
  barReplica: ReactNode
  /** Incremented by the parent to request an animated close (e.g. when a destination row is tapped). */
  closeRequest: number
  onCover(): void
  onUncover(): void
  onClosed(): void
  children: (progress: Animated.Value) => ReactNode
}>

/** Staggered top-to-bottom fade + slide-up wrapper for menu elements, balanced after the glass opens. */
export function MorphMenuElement({ progress, index, total, children }: {
  progress: Animated.Value
  index: number
  total: number
  children: ReactNode
}) {
  const step = total > 1 ? 0.4 / (total - 1) : 0
  const start = index * step
  const end = Math.min(1, start + 0.45)
  return (
    <Animated.View
      style={{
        opacity: progress.interpolate({ inputRange: [start, end], outputRange: [0, 1], extrapolate: 'clamp' }),
        transform: [
          { translateY: progress.interpolate({ inputRange: [start, end], outputRange: [12, 0], extrapolate: 'clamp' }) },
          { scale: progress.interpolate({ inputRange: [start, end], outputRange: [0.96, 1], extrapolate: 'clamp' }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  )
}

/**
 * In-tree iOS More menu overlay (no Modal presentation lag). On iOS 26+ with motion enabled, a single pure
 * SwiftUI Liquid Glass surface morphs directly from the navbar capsule rect into the menu and back while the
 * menu rows cascade top-to-bottom on open and fade out immediately on close so text never lingers or flashes.
 */
export function MoreMenuMorph({ anchor, label, barReplica, closeRequest, onCover, onUncover, onClosed, children }: MoreMenuMorphProps) {
  const colors = useColors()
  const reduceMotion = useReduceMotion()
  const morph = supportsGlass && !reduceMotion
  const window = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [rect, setRect] = useState<Rect>()
  const [phase, setPhase] = useState<'preparing' | 'squeeze' | 'open' | 'closing'>(() => (morph ? 'preparing' : 'open'))
  const done = useRef(false)
  const closed = useRef(false)
  const onCoverRef = useRef(onCover)
  onCoverRef.current = onCover
  const onUncoverRef = useRef(onUncover)
  onUncoverRef.current = onUncover
  const onClosedRef = useRef(onClosed)
  onClosedRef.current = onClosed

  // Dedicated values so open stagger and close fade never fight each other.
  const openProgress = useRef(new Animated.Value(0)).current
  const contentOpacity = useRef(new Animated.Value(1)).current
  const replicaOpacity = useRef(new Animated.Value(1)).current
  const replicaScale = useRef(new Animated.Value(1)).current
  const contentSpring = useRef(new Animated.Value(0)).current

  const finishClosed = () => {
    if (closed.current) return
    closed.current = true
    onUncoverRef.current()
    onClosedRef.current()
  }

  const dismiss = () => {
    // The page's bottom soft edge shrinks as the menu starts collapsing, however it was dismissed.
    setMoreMenuOpen(false)
    if (done.current) return
    done.current = true
    if (!morph) {
      Animated.timing(openProgress, { toValue: 0, duration: 150, easing: CLOSE_EASING, useNativeDriver: true }).start(finishClosed)
      return
    }
    setPhase('closing')
  }

  const lastClose = useRef(closeRequest)
  useEffect(() => {
    if (closeRequest !== lastClose.current) {
      lastClose.current = closeRequest
      dismiss()
    }
  }, [closeRequest])

  // Wait one frame after layout so freshly mounted icons decode before the first visible animation frame.
  useEffect(() => {
    if (!morph) {
      onCoverRef.current()
      Animated.timing(openProgress, { toValue: 1, duration: OPEN_MS, easing: OPEN_EASING, useNativeDriver: true }).start()
      return
    }
    if (phase !== 'preparing' || !rect) return
    const frameId = requestAnimationFrame(() => {
      onCoverRef.current()
      setPhase('squeeze')
    })
    return () => cancelAnimationFrame(frameId)
  }, [morph, phase, rect, openProgress])

  useEffect(() => {
    if (!morph) return
    if (phase === 'squeeze') {
      const anim = Animated.parallel([
        Animated.timing(replicaScale, { toValue: SQUEEZE_WIDTH, duration: SQUEEZE_MS, easing: OPEN_EASING, useNativeDriver: true }),
        Animated.timing(replicaOpacity, { toValue: 0.55, duration: SQUEEZE_MS, easing: OPEN_EASING, useNativeDriver: true }),
      ])
      anim.start()
      const timer = setTimeout(() => setPhase('open'), SQUEEZE_MS)
      return () => {
        clearTimeout(timer)
        anim.stop()
      }
    }
    if (phase === 'open') {
      const anim = Animated.parallel([
        Animated.timing(replicaOpacity, { toValue: 0, duration: 90, easing: OPEN_EASING, useNativeDriver: true }),
        Animated.timing(replicaScale, { toValue: 0.5, duration: 140, easing: OPEN_EASING, useNativeDriver: true }),
        Animated.spring(contentSpring, { toValue: 1, ...CONTENT_SPRING, useNativeDriver: true }),
        Animated.sequence([
          Animated.delay(STAGGER_DELAY_MS),
          Animated.timing(openProgress, { toValue: 1, duration: OPEN_MS, easing: OPEN_EASING, useNativeDriver: true }),
        ]),
      ])
      anim.start()
      return () => anim.stop()
    }
    if (phase === 'closing') {
      const anim = Animated.parallel([
        Animated.timing(contentOpacity, { toValue: 0, duration: CLOSE_FADE_MS, easing: CLOSE_EASING, useNativeDriver: true }),
        Animated.sequence([
          Animated.delay(70),
          Animated.parallel([
            Animated.timing(replicaOpacity, { toValue: 1, duration: GLASS_CLOSE_MS - 70, easing: OPEN_EASING, useNativeDriver: true }),
            Animated.timing(replicaScale, { toValue: 1, duration: GLASS_CLOSE_MS - 70, easing: OPEN_EASING, useNativeDriver: true }),
          ]),
        ]),
      ])
      anim.start(({ finished }) => {
        if (finished) finishClosed()
      })
      return () => anim.stop()
    }
  }, [morph, phase, openProgress, contentOpacity, replicaOpacity, replicaScale, contentSpring])

  // Align the menu's bottom, left, and width pixel-for-pixel with the navbar capsule.
  const left = anchor.x
  const width = anchor.width
  const bottom = Math.max(0, window.height - (anchor.y + anchor.height))
  const maxHeight = Math.max(220, anchor.y + anchor.height - insets.top - 24)
  const expanded = morph && phase === 'open'
  const squeezed: Rect = {
    x: anchor.x + (anchor.width * (1 - SQUEEZE_WIDTH)) / 2,
    y: anchor.y + (anchor.height * (1 - SQUEEZE_HEIGHT)) / 2,
    width: anchor.width * SQUEEZE_WIDTH,
    height: anchor.height * SQUEEZE_HEIGHT,
  }
  const glass = expanded && rect ? rect : phase === 'squeeze' ? squeezed : anchor
  const glassStage = expanded ? 2 : phase === 'squeeze' ? 1 : 0
  const glassAnimation =
    phase === 'squeeze'
      ? Animation.snappy({ duration: SQUEEZE_MS / 1000, extraBounce: 0 })
      : phase === 'closing'
        ? Animation.snappy({ duration: GLASS_CLOSE_MS / 1000, extraBounce: 0.08 })
        : Animation.spring({ duration: GLASS_OPEN_MS / 1000, bounce: GLASS_OPEN_BOUNCE })
  const overlayVisible = !morph || phase !== 'preparing'

  return (
    <View pointerEvents="box-none" style={styles.root}>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={dismiss} />
      <View collapsable={false} pointerEvents={!morph || phase === 'open' ? 'box-none' : 'none'} style={[StyleSheet.absoluteFill, !overlayVisible && styles.hidden]}>
        {morph && (
          <Host pointerEvents="none" ignoreSafeArea="all" style={StyleSheet.absoluteFill}>
            <Rectangle
              modifiers={[
                foregroundStyle('transparent'),
                frame({ width: glass.width, height: glass.height }),
                glassEffect({ glass: { variant: 'regular' }, shape: 'roundedRectangle', cornerRadius: expanded ? RADIUS : glass.height / 2 }),
                offset({ x: glass.x, y: glass.y }),
                frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
                animation(glassAnimation, glassStage),
              ]}
            />
          </Host>
        )}

        {/* Navbar icons replica at the exact anchor rect: fades out quickly on open, fades back in cleanly on close. */}
        {morph && (
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.replica,
              {
                left: anchor.x,
                top: anchor.y,
                width: anchor.width,
                height: anchor.height,
                opacity: replicaOpacity,
                transform: [{ scale: replicaScale }],
              },
            ]}
          >
            {barReplica}
          </Animated.View>
        )}

        {/* Menu contents: pure transparent over SwiftUI Liquid Glass on iOS 26+, card fallback earlier. */}
        <Animated.View
          accessibilityViewIsModal
          accessibilityLabel={label}
          onAccessibilityEscape={dismiss}
          onLayout={(event) => {
            const next = event.nativeEvent.layout
            if (next.width <= 0 || next.height <= 0) return
            setRect((prev) => (prev && prev.x === next.x && prev.y === next.y && prev.width === next.width && prev.height === next.height ? prev : next))
          }}
          style={[
            styles.menu,
            { left, bottom, width, maxHeight },
            morph
              ? {
                  opacity: contentOpacity,
                  transformOrigin: 'bottom',
                  transform: [
                    { translateY: contentSpring.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) },
                    { scale: contentSpring.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
                  ],
                }
              : {
                  backgroundColor: colors.tile,
                  borderColor: colors.separator,
                  borderWidth: StyleSheet.hairlineWidth,
                  opacity: openProgress,
                  transform: [
                    { translateX: openProgress.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
                    { translateY: openProgress.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) },
                    { scale: openProgress.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
                  ],
                },
          ]}
        >
          {children(openProgress)}
        </Animated.View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 25 },
  hidden: { opacity: 0 },
  replica: { position: 'absolute', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 5, gap: 4 },
  menu: {
    position: 'absolute',
    borderRadius: RADIUS,
    overflow: 'hidden',
    padding: 10,
  },
})
