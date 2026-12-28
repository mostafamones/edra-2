import { setMoreMenuOpen } from '../../chrome/navState.ts'
import { useEffect, useRef, type ReactNode } from 'react'
import { Animated, BackHandler, Easing, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useColors } from '../../features/sessions/screens/theme.ts'
import type { Rect } from './menuPlacement.ts'

const RADIUS = 30

export type MoreMenuMorphProps = Readonly<{
  anchor: Rect
  label: string
  barReplica: ReactNode
  closeRequest: number
  onCover(): void
  onUncover(): void
  onClosed(): void
  children: (progress: Animated.Value) => ReactNode
}>

/** Staggered top-to-bottom fade + slide-up wrapper for menu elements, balanced after the menu opens. */
export function MorphMenuElement({ progress, index, total, children }: {
  progress: Animated.Value
  index: number
  total: number
  children: ReactNode
}) {
  const step = total > 1 ? 0.48 / (total - 1) : 0
  const start = index * step
  const end = Math.min(1, start + 0.5)
  return (
    <Animated.View
      style={{
        opacity: progress.interpolate({ inputRange: [start, end], outputRange: [0, 1], extrapolate: 'clamp' }),
        transform: [
          { translateY: progress.interpolate({ inputRange: [start, end], outputRange: [26, 0], extrapolate: 'clamp' }) },
          { scale: progress.interpolate({ inputRange: [start, end], outputRange: [0.97, 1], extrapolate: 'clamp' }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  )
}

/** Android / non-iOS More menu: in-tree overlay aligned to the navbar capsule, scaling from the More side. */
export function MoreMenuMorph({ anchor, label, closeRequest, onCover, onUncover, onClosed, children }: MoreMenuMorphProps) {
  const colors = useColors()
  const window = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const progress = useRef(new Animated.Value(0)).current
  const done = useRef(false)
  const closed = useRef(false)
  const onCoverRef = useRef(onCover)
  onCoverRef.current = onCover
  const onUncoverRef = useRef(onUncover)
  onUncoverRef.current = onUncover
  const onClosedRef = useRef(onClosed)
  onClosedRef.current = onClosed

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
    Animated.timing(progress, { toValue: 0, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(finishClosed)
  }

  useEffect(() => {
    onCoverRef.current()
    Animated.sequence([
      Animated.delay(110),
      Animated.timing(progress, { toValue: 1, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start()
  }, [progress])

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      dismiss()
      return true
    })
    return () => sub.remove()
  }, [])

  const lastClose = useRef(closeRequest)
  useEffect(() => {
    if (closeRequest !== lastClose.current) {
      lastClose.current = closeRequest
      dismiss()
    }
  }, [closeRequest])

  const left = anchor.x
  const width = anchor.width
  const bottom = Math.max(0, window.height - (anchor.y + anchor.height))
  const maxHeight = Math.max(220, anchor.y + anchor.height - insets.top - 24)

  return (
    <View pointerEvents="box-none" style={styles.root}>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={dismiss} />
      <Animated.View
        accessibilityViewIsModal
        accessibilityLabel={label}
        onAccessibilityEscape={dismiss}
        style={[
          styles.menu,
          {
            left,
            bottom,
            width,
            maxHeight,
            backgroundColor: colors.tile,
            borderColor: colors.separator,
            opacity: progress,
            transform: [
              { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
              { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) },
              { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
            ],
          },
        ]}
      >
        {children(progress)}
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 25 },
  menu: {
    position: 'absolute',
    borderRadius: RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    padding: 10,
    elevation: 12,
  },
})
