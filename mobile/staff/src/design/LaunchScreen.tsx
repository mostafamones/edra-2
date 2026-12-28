import { useEffect, useState } from 'react'
import { Animated, Easing, StyleSheet, View } from 'react-native'
import { useReduceMotion } from '../platform/chrome/boldText.ts'
import { Logo } from './Logo.tsx'
import { useTheme } from './theme.ts'

/** A launch this long earns the loading line; quicker launches show only the mark. */
const PATIENCE = 1200
const TRACK = 56

// Launch passes through several owners (fonts, session restore, first academy load), each mounting its own
// LaunchScreen. The motion lives here, once per process, so every mount continues the same breath and sweep instead
// of replaying them: the phases read as one screen.
const breathe = new Animated.Value(0)
const sweep = new Animated.Value(0)
let launchedAt: number | null = null
let breathing: Animated.CompositeAnimation | null = null
let sweeping: Animated.CompositeAnimation | null = null

const startBreathing = () => {
  breathing ??= Animated.loop(Animated.sequence([
    Animated.timing(breathe, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    Animated.timing(breathe, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
  ]))
  breathing.start()
}
const startSweeping = () => {
  sweeping ??= Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }))
  sweeping.start()
}

/**
 * The one launch surface, from the native splash to the first academy screen: the EDRA wordmark centered on the
 * canvas, exactly where the native launch screen draws it (app.config.ts, 132 pt wide), so the handoff is invisible.
 * It breathes slowly; a thin line sweeps beneath it only when loading runs long. No chrome, account picture or text.
 * Reduce Motion keeps the mark still and the line static.
 */
export function LaunchScreen({ label = 'Loading Edra' }: { label?: string }) {
  const theme = useTheme()
  const reduceMotion = useReduceMotion()
  launchedAt ??= Date.now()
  const [slow, setSlow] = useState(() => Date.now() - launchedAt! >= PATIENCE)

  useEffect(() => {
    if (slow) return
    const timer = setTimeout(() => setSlow(true), Math.max(0, PATIENCE - (Date.now() - launchedAt!)))
    return () => clearTimeout(timer)
  }, [slow])
  useEffect(() => {
    if (reduceMotion) return
    startBreathing()
    // Left running between mounts on purpose; stopped only when the last launch screen goes away for good.
    return () => { requestAnimationFrame(() => { if (!mounted) { breathing?.stop(); sweeping?.stop() } }) }
  }, [reduceMotion])
  useEffect(() => {
    if (slow && !reduceMotion) startSweeping()
  }, [slow, reduceMotion])
  useEffect(() => {
    mounted += 1
    return () => { mounted -= 1 }
  }, [])

  const opacity = reduceMotion ? 1 : breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 0.62] })
  return (
    <View style={[styles.screen, { backgroundColor: theme.canvas }]} accessible accessibilityRole="progressbar" accessibilityLabel={label}>
      <Animated.View style={{ opacity }}>
        <Logo width={132} />
      </Animated.View>
      <View style={[styles.track, { backgroundColor: theme.fill, opacity: slow ? 1 : 0 }]}>
        <Animated.View style={[styles.bar, { backgroundColor: theme.accent },
          reduceMotion ? styles.still : { transform: [{ translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: [-TRACK / 2, TRACK] }) }] }]} />
      </View>
    </View>
  )
}

let mounted = 0

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // Below the mark without moving it off the centre the native launch screen uses.
  track: { position: 'absolute', top: '50%', marginTop: 44, width: TRACK, height: 3, borderRadius: 1.5, overflow: 'hidden' },
  bar: { width: TRACK / 2, height: 3, borderRadius: 1.5 },
  still: { width: TRACK },
})
