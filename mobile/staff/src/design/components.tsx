import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, Easing, Pressable, StyleSheet, Text as NativeText, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native'
import { useReduceMotion } from '../platform/chrome/boldText.ts'
import { FeatureIcon } from '../platform/chrome/FeatureIcon.tsx'
import { faceFor } from './fonts.ts'

export { faceFor }
import { RISE, SKELETON_DELAY, SKELETON_FADE, SKELETON_PULSE } from './motion.ts'
import { useTheme } from './theme.ts'
import { type, type TypeVariant } from './type.ts'

/**
 * Text in one of the approved styles, in the theme's text color unless `color` is given. A `fontWeight` in `style`
 * selects the matching bundled Figtree face (custom faces must not be synthesized), unless `style` names a family.
 */
export function Text({ variant = 'body', color, style, ...props }: TextProps & { variant?: TypeVariant; color?: string; style?: StyleProp<TextStyle> }) {
  const theme = useTheme()
  const flat = StyleSheet.flatten(style) ?? {}
  let resolved: TextStyle = flat
  if (flat.fontWeight !== undefined && !flat.fontFamily) {
    const { fontWeight, ...rest } = flat
    resolved = { ...rest, fontFamily: faceFor(fontWeight, type[variant].fontFamily) }
  }
  return <NativeText {...props} style={[type[variant], { color: color ?? theme.text }, resolved]} />
}

/** A raised surface: the card color with the 1 pt token border, as the web cards. */
export function Card({ children, style, padded }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const theme = useTheme()
  return <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }, padded && styles.padded, style]}>{children}</View>
}

const easing = Easing.bezier(...RISE.bezier)

/** The web rise-in: content enters 12 pt below and fades in, staggered by `index`. Off with Reduce Motion. */
export function Rise({ index = 0, children, style }: { index?: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion()
  const progress = useRef(new Animated.Value(reduce ? 1 : 0)).current
  useEffect(() => {
    if (reduce) return progress.setValue(1)
    const animation = Animated.timing(progress, { toValue: 1, duration: RISE.duration, delay: index * RISE.stagger, easing, useNativeDriver: true })
    animation.start()
    return () => animation.stop()
  }, [index, progress, reduce])
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [RISE.distance, 0] })
  return <Animated.View style={[style, { opacity: progress, transform: [{ translateY }] }]}>{children}</Animated.View>
}

/**
 * Loading placeholder that shows only after 400 ms and fades out over 350 ms once `loading` ends, over (not instead
 * of) the content area. Never a full-screen interstitial. Reduce Motion drops it without fading.
 */
export function Skeleton({ loading, children, style }: { loading: boolean; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion()
  const [shown, setShown] = useState(false)
  const opacity = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (loading) {
      opacity.setValue(1)
      const timer = setTimeout(() => setShown(true), SKELETON_DELAY)
      return () => clearTimeout(timer)
    }
    if (!shown) return
    if (reduce) return setShown(false)
    const fade = Animated.timing(opacity, { toValue: 0, duration: SKELETON_FADE, easing: Easing.out(Easing.quad), useNativeDriver: true })
    fade.start(({ finished }) => finished && setShown(false))
    return () => fade.stop()
  }, [loading, opacity, reduce, shown])
  if (!shown) return null
  return (
    <Animated.View pointerEvents="none" accessible accessibilityLabel={loading ? 'Loading' : undefined} style={[style, { opacity }]} importantForAccessibility={loading ? 'yes' : 'no-hide-descendants'}>
      {children}
    </Animated.View>
  )
}

/** A gently pulsing skeleton block in the placeholder fill. Respects Reduce Motion. */
export function Bone({ style }: { style?: StyleProp<ViewStyle> }) {
  const theme = useTheme()
  const reduce = useReduceMotion()
  const pulse = useRef(new Animated.Value(reduce ? SKELETON_PULSE.reduced : SKELETON_PULSE.initial)).current
  useEffect(() => {
    if (reduce) {
      pulse.setValue(SKELETON_PULSE.reduced)
      return
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: SKELETON_PULSE.max, duration: SKELETON_PULSE.duration, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: SKELETON_PULSE.min, duration: SKELETON_PULSE.duration, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [pulse, reduce])
  return <Animated.View style={[{ backgroundColor: theme.dark ? theme.card : theme.fill, borderRadius: 12, opacity: pulse }, style]} />
}

/** A text line's box at its exact line height with a centered pulsing bone, keeping text's final space. */
export function BoneLine({ height, size, width }: { height: number; size: number; width: number | `${number}%` }) {
  return (
    <View style={{ height, justifyContent: 'center' }}>
      <Bone style={{ width, height: size, borderRadius: size / 2 }} />
    </View>
  )
}

/** Compact pulsing skeleton placeholder for inline busy/loading indicators (replaces spinners). */
export function InlineBone({ width = 20, height = 20, radius = 10, label, style }: {
  width?: number; height?: number; radius?: number; label?: string; style?: StyleProp<ViewStyle>
}) {
  return (
    <View accessible={!!label} accessibilityLabel={label} style={style}>
      <Bone style={{ width, height, borderRadius: radius }} />
    </View>
  )
}

/** Multi-row pulsing skeleton list for loading screens, sheets, and search states. */
export function SkeletonRows({ rows = 4, label = 'Loading', compact = false, style }: {
  rows?: number; label?: string; compact?: boolean; style?: StyleProp<ViewStyle>
}) {
  const widths = ['68%', '54%', '76%', '60%', '72%'] as const
  return (
    <View accessible accessibilityLabel={label} style={[styles.skeletonList, compact && styles.skeletonCompact, style]}>
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} style={styles.skeletonRow}>
          <Bone style={[styles.skeletonAvatar, compact && styles.skeletonAvatarCompact]} />
          <View style={styles.skeletonLines}>
            <Bone style={{ height: compact ? 12 : 14, width: widths[i % widths.length], borderRadius: 6 }} />
            <Bone style={{ height: compact ? 10 : 11, width: '42%', borderRadius: 5 }} />
          </View>
        </View>
      ))}
    </View>
  )
}

export type NoticeTone = 'info' | 'warning' | 'success'

/** A status banner (states.html): icon, title, optional detail and action. Announced politely. */
export function Notice({ icon, title, detail, action, onAction, tone = 'info' }: {
  icon: string; title: string; detail?: string | null; action?: string; onAction?: () => void; tone?: NoticeTone
}) {
  const theme = useTheme()
  const tint = tone === 'success' ? theme.accentText : tone === 'warning' ? (theme.dark ? '#FDB863' : '#9A5B00') : theme.muted
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.notice, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <FeatureIcon name={icon} size={22} color={tint} />
      <View style={styles.flex}>
        <Text variant="title" color={tone === 'info' ? theme.text : tint}>{title}</Text>
        {!!detail && <Text variant="small" color={theme.muted}>{detail}</Text>}
      </View>
      {action && onAction && (
        <Pressable accessibilityRole="button" hitSlop={8} onPress={onAction}><Text variant="button" color={theme.accentText}>{action}</Text></Pressable>
      )}
    </View>
  )
}

/** A centered state (states.html): icon well, title, optional detail and up to two actions. */
export function CenterState({ icon, title, detail, primary, secondary, warn }: {
  icon: string; title: string; detail?: string | null
  primary?: { title: string; onPress: () => void }; secondary?: { title: string; onPress: () => void }; warn?: boolean
}) {
  const theme = useTheme()
  return (
    <View style={styles.center}>
      <View style={[styles.well, { backgroundColor: warn ? theme.fill : theme.soft }]}>
        <FeatureIcon name={icon} size={40} color={warn ? theme.muted : theme.accentText} />
      </View>
      <Text variant="section" style={styles.centerText} accessibilityRole="header">{title}</Text>
      {!!detail && <Text variant="body" color={theme.muted} style={styles.centerText}>{detail}</Text>}
      {primary && <PrimaryButton title={primary.title} onPress={primary.onPress} />}
      {secondary && <SecondaryButton title={secondary.title} onPress={secondary.onPress} />}
    </View>
  )
}

/** `destructive`: the confirming action of an irreversible step, filled with the danger color. */
export function PrimaryButton({ title, onPress, disabled, destructive }: { title: string; onPress: () => void; disabled?: boolean; destructive?: boolean }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: destructive ? theme.danger : theme.accent, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }]}>
      <Text variant="button" color={destructive ? '#ffffff' : theme.dark ? '#000000' : theme.onAccent} style={styles.centerText}>{title}</Text>
    </Pressable>
  )
}

export function SecondaryButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: theme.fill, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }]}>
      <Text variant="button" color={theme.accentText} style={styles.centerText}>{title}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  padded: { padding: 16 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, borderWidth: 1 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  center: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40, paddingHorizontal: 24, gap: 12 },
  well: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  centerText: { textAlign: 'center' },
  button: { minHeight: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22, alignSelf: 'stretch', marginTop: 4 },
  skeletonList: { paddingHorizontal: 16, paddingVertical: 16, gap: 14, alignSelf: 'stretch' },
  skeletonCompact: { paddingVertical: 8, gap: 10 },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  skeletonAvatar: { width: 40, height: 40, borderRadius: 20 },
  skeletonAvatarCompact: { width: 32, height: 32, borderRadius: 16 },
  skeletonLines: { flex: 1, gap: 7 },
})
