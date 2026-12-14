import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, Easing, Pressable, StyleSheet, Text as NativeText, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native'
import { useReduceMotion } from '../platform/chrome/boldText.ts'
import { FeatureIcon } from '../platform/chrome/FeatureIcon.tsx'
import { FONTS } from './fonts.ts'
import { RISE, SKELETON_DELAY, SKELETON_FADE } from './motion.ts'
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
    resolved = { ...rest, fontFamily: faceFor(fontWeight) }
  }
  return <NativeText {...props} style={[type[variant], { color: color ?? theme.text }, resolved]} />
}

/** The bundled Figtree face for a CSS weight. */
export function faceFor(weight: TextStyle['fontWeight']): string {
  const value = typeof weight === 'number' ? weight : weight === 'bold' ? 700 : weight === 'normal' || weight === undefined ? 400 : Number(weight)
  return value >= 600 ? FONTS.bodySemibold : value >= 500 ? FONTS.bodyMedium : FONTS.body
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

/** A skeleton block in the placeholder fill. */
export function Bone({ style }: { style?: StyleProp<ViewStyle> }) {
  const theme = useTheme()
  return <View style={[{ backgroundColor: theme.dark ? theme.card : theme.fill, borderRadius: 12 }, style]} />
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

export function PrimaryButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: theme.accent, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }]}>
      <Text variant="button" color={theme.dark ? '#000000' : theme.onAccent} style={styles.centerText}>{title}</Text>
    </Pressable>
  )
}

export function SecondaryButton({ title, onPress }: { title: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.button, { backgroundColor: theme.fill, opacity: pressed ? 0.75 : 1 }]}>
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
})
