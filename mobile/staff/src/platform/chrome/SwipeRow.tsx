import { impactAsync, ImpactFeedbackStyle } from 'expo-haptics'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from './FeatureIcon.tsx'

/** `color` is the action's hue; the button draws it as a soft tint of the row with the hue on the glyph and title. */
export type SwipeAction = { key: string; title: string; icon: string; color: string; onPress: () => void }

const BUTTON = 74
const OPEN_AT = 44
/** Past this a release runs the outermost action, as Mail's full swipe. */
const FULL_AT = 210

// One open row at a time: opening another closes the previous.
let closeOpen: (() => void) | null = null

const mix = (a: string, b: string, t: number) => {
  const p = (s: string, i: number) => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16)
  const c = (i: number) => Math.round(p(a, i) * t + p(b, i) * (1 - t)).toString(16).padStart(2, '0')
  return `#${c(0)}${c(1)}${c(2)}`
}

/** An action color as a subtle fill on `background` with a readable ink (swipe buttons, profile actions). */
export function actionTint(color: string, background: string, dark: boolean) {
  return { tint: mix(color, background, dark ? 0.2 : 0.14), ink: dark ? mix(color, '#FFFFFF', 0.85) : mix(color, '#000000', 0.78) }
}

const SwipeLock = createContext<((locked: boolean) => void) | null>(null)
/** Wraps a list of swipe rows; pair with `useSwipeScrollLock` so a row being swiped freezes the list's scroll. */
export const SwipeLockProvider = SwipeLock.Provider

/** The list's `scrollEnabled` and the lock its rows set while one is being swiped horizontally. */
export function useSwipeScrollLock() {
  const [locked, setLocked] = useState(false)
  return { scrollEnabled: !locked, lock: setLocked }
}

/**
 * A row with iOS list swipe actions on both edges: swiping right reveals `leading`, swiping left reveals `trailing`.
 * A full swipe runs that side's outermost action (with a light tap as it arms); a tap on the row while open closes it.
 */
export function SwipeRow({ leading = [], trailing = [], disabled, background, fullSwipe = true, children }: {
  leading?: readonly SwipeAction[]; trailing?: readonly SwipeAction[]; disabled?: boolean; background: string
  /** `false`: a long swipe only reveals the buttons (resisting past them) and never runs one by itself. */
  fullSwipe?: boolean
  children: ReactNode
}) {
  const theme = useTheme()
  const [open, setOpen] = useState(false)
  const lock = useContext(SwipeLock)
  const live = useRef({ leading, trailing, disabled, fullSwipe, lock })
  live.current = { leading, trailing, disabled, fullSwipe, lock }
  const [row] = useState(() => {
    const x = new Animated.Value(0)
    let offset = 0
    let armed = false
    const release = () => live.current.lock?.(false)
    const settle = (to: number) => {
      offset = to
      setOpen(to !== 0)
      Animated.spring(x, { toValue: to, useNativeDriver: true, stiffness: 420, damping: 38, mass: 1 }).start()
      if (to !== 0) {
        if (closeOpen && closeOpen !== close) closeOpen()
        closeOpen = close
      } else if (closeOpen === close) closeOpen = null
    }
    const close = () => { if (offset !== 0) settle(0) }
    const widths = () => ({ lead: live.current.leading.length * BUTTON, trail: live.current.trailing.length * BUTTON })
    const pan = PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => {
        if (live.current.disabled || Math.abs(g.dx) <= 10 || Math.abs(g.dx) <= Math.abs(g.dy) * 1.6) return false
        const { lead, trail } = widths()
        return offset !== 0 || (g.dx > 0 ? lead > 0 : trail > 0)
      },
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      // Once a horizontal swipe has the row, the list stops scrolling until the finger lifts.
      onPanResponderGrant: () => { armed = false; x.stopAnimation(); live.current.lock?.(true) },
      onPanResponderMove: (_, g) => {
        const { lead, trail } = widths()
        const raw = Math.min(lead ? Infinity : 0, Math.max(trail ? -Infinity : 0, offset + g.dx))
        const w = raw >= 0 ? lead : trail
        const size = Math.abs(raw)
        // Rubber band past the buttons until the full-swipe point (stiffer when there is no full swipe).
        const value = Math.sign(raw) * (size <= w ? size : w + (size - w) * (live.current.fullSwipe ? 0.75 : 0.2))
        x.setValue(value)
        const full = live.current.fullSwipe && Math.abs(value) >= FULL_AT
        if (full !== armed) {
          armed = full
          void impactAsync(ImpactFeedbackStyle.Light).catch(() => {})
        }
      },
      onPanResponderRelease: (_, g) => {
        release()
        const { lead, trail } = widths()
        const end = offset + g.dx
        if (armed) {
          armed = false
          settle(0)
          const side = end > 0 ? live.current.leading : live.current.trailing
          side[end > 0 ? 0 : side.length - 1]?.onPress()
        } else if (end > 0) settle(lead && (end > OPEN_AT || g.vx > 0.4) ? lead : 0)
        else settle(trail && (-end > OPEN_AT || g.vx < -0.4) ? -trail : 0)
      },
      onPanResponderTerminate: () => { release(); settle(offset) },
    })
    return { x, pan, close }
  })
  const { x, pan, close } = row
  useEffect(() => () => { if (closeOpen === close) closeOpen = null; live.current.lock?.(false) }, [close])
  useEffect(() => { if (disabled) close() }, [disabled, close])

  const button = (action: SwipeAction, reveal: Animated.AnimatedInterpolation<number>) => {
    const { tint, ink } = actionTint(action.color, background, theme.dark)
    return (
      <Animated.View key={action.key} style={[styles.button, { backgroundColor: tint, transform: [{ translateX: reveal }] }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={action.title} style={styles.press}
          onPress={() => { close(); action.onPress() }}>
          <FeatureIcon name={action.icon} size={22} color={ink} />
          <Text style={[styles.title, { color: ink }]} numberOfLines={1}>{action.title}</Text>
        </Pressable>
      </Animated.View>
    )
  }
  const lead = leading.length * BUTTON
  const trail = trailing.length * BUTTON

  return (
    <View style={styles.shell}>
      {/* Only the side being revealed is drawn, so its tint never shows through the other edge. */}
      <Animated.View style={[StyleSheet.absoluteFill, styles.lead, { opacity: x.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }) }]}
        pointerEvents={open ? 'box-none' : 'none'}>
        {leading.map((action, index) => button(action,
          x.interpolate({ inputRange: [0, lead || 1], outputRange: [-(index + 1) * BUTTON * 0.5, 0], extrapolate: 'clamp' })))}
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, styles.trail, { opacity: x.interpolate({ inputRange: [-1, 0], outputRange: [1, 0], extrapolate: 'clamp' }) }]}
        pointerEvents={open ? 'box-none' : 'none'}>
        {trailing.map((action, index) => button(action,
          x.interpolate({ inputRange: [-(trail || 1), 0], outputRange: [0, (trailing.length - index) * BUTTON * 0.5], extrapolate: 'clamp' })))}
      </Animated.View>
      <Animated.View {...pan.panHandlers} style={{ backgroundColor: background, transform: [{ translateX: x }] }}>
        {children}
        {open && <Pressable accessible={false} onPress={close} style={StyleSheet.absoluteFill} />}
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  shell: { overflow: 'hidden' },
  lead: { flexDirection: 'row', justifyContent: 'flex-start' },
  trail: { flexDirection: 'row', justifyContent: 'flex-end' },
  button: { width: BUTTON, height: '100%' },
  press: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  title: { fontSize: 12, fontWeight: '600' },
})
