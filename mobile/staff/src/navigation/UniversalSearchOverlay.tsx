import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import {
  Animated, BackHandler, Easing, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { destinationInfo, type Destination } from '../app/destinations.ts'
import {
  runUniversalSearch, SEARCH_CATEGORIES, type SearchCategory, type SearchEntry, type UniversalSearchDeps, type UniversalSearchState,
} from '../app/universalSearch.ts'
import { Bone, BoneLine } from '../design/components.tsx'
import { FONTS } from '../design/fonts.ts'
import { type, useColors } from '../features/sessions/screens/theme.ts'
import { FilterChip, GlassCapsule } from '../platform/chrome/Controls'
import { FeatureIcon } from '../platform/chrome/FeatureIcon.tsx'
import { BottomBarBlur, StatusBarBlur } from '../platform/chrome/StatusBarBlur'
import { overlayBottomEdge } from '../platform/chrome/scrollEdgeLayout.ts'

const BAR = 46
const INITIAL: UniversalSearchState = { status: 'idle', sections: [], error: null, partialError: null }

export type UniversalSearchOverlayProps = Readonly<{
  /** The destination active when Search was opened; shown on the return control and preserved on dismiss. */
  previous: Destination
  /** Where the navigation bar sat (its bottom offset, side inset, height and the gap before the Search circle), so
   * the bar morphs into the return control and the Search circle into the field. */
  nav: { bottom: number; inset: number; height: number; gap: number }
  /** The navigation bar's icons, drawn inside the morphing return control while it is still wide. */
  barReplica: ReactNode
  /** The overlay's glass has drawn over the bar, so the bar underneath can hide. */
  onReady?: () => void
  deps: UniversalSearchDeps
  onOpenEntry: (entry: SearchEntry) => void
  onClose: () => void
}>

/**
 * Native-style universal staff search overlay: replaces the floating bottom navigation bar with a full-width
 * search capsule, a return control for the previous destination on the left, and a close X on the right.
 */
export function UniversalSearchOverlay({ previous, nav, barReplica, onReady, deps, onOpenEntry, onClose }: UniversalSearchOverlayProps) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<SearchCategory | 'all'>('all')
  const [state, setState] = useState<UniversalSearchState>(INITIAL)
  const [retryToken, setRetryToken] = useState(0)
  const [keyboardHeight, setKeyboardHeight] = useState(0)
  const { width } = useWindowDimensions()
  // 0: the navigation bar and Search circle; 1: the return control, field and close button. Springs with a little
  // bounce, like the More menu.
  const progress = useRef(new Animated.Value(0)).current
  const lift = useRef(new Animated.Value(0)).current
  const closing = useRef(false)
  const restRef = useRef(0)
  // Starts on the bar's exact geometry; the morph begins (and the bar underneath hides) once this glass has drawn.
  const readyRef = useRef(onReady)
  readyRef.current = onReady
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        readyRef.current?.()
        Animated.spring(progress, { toValue: 1, useNativeDriver: false, stiffness: 300, damping: 24, mass: 1 }).start()
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [progress])
  const close = () => {
    if (closing.current) return
    closing.current = true
    Keyboard.dismiss()
    Animated.spring(progress, { toValue: 0, useNativeDriver: false, stiffness: 340, damping: 32, mass: 1, restDisplacementThreshold: 0.001, restSpeedThreshold: 0.01 }).start(() => onClose())
  }
  const closeRef = useRef(close)
  closeRef.current = close

  // Ride smoothly above the software keyboard on iOS and Android.
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const move = (height: number, duration?: number) => {
      setKeyboardHeight(height)
      Animated.timing(lift, { toValue: height > 0 ? height + 10 - restRef.current : 0, duration: duration ?? 250, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start()
    }
    const show = Keyboard.addListener(showEvent, (e) => move(e.endCoordinates.height, e.duration))
    const hide = Keyboard.addListener(hideEvent, (e) => move(0, e.duration))
    return () => { show.remove(); hide.remove() }
  }, [lift])

  // Android hardware back dismisses search and restores the previous tab.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeRef.current()
      return true
    })
    return () => sub.remove()
  }, [])

  // Debounced parallel fan-out across all staff entity search endpoints; stale requests abort cleanly.
  useEffect(() => {
    const trimmed = query.trim()
    if (!trimmed) {
      setState(INITIAL)
      return
    }
    const controller = new AbortController()
    setState((prev) => ({ ...prev, status: 'loading', error: null }))
    const timer = setTimeout(() => {
      void runUniversalSearch(trimmed, deps, controller.signal).then((next) => {
        if (next && !controller.signal.aborted) setState(next)
      })
    }, 240)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, deps, retryToken])

  const prevInfo = destinationInfo(previous)
  const rest = Platform.OS === 'ios' ? Math.max(insets.bottom - 4, 12) : insets.bottom + 12
  const bottomOffset = keyboardHeight > 0 ? keyboardHeight + 10 : rest
  // The bar's geometry along the morph (absolute x within the screen).
  const navWidth = width - nav.inset * 2 - nav.height - nav.gap
  const fieldLeft = 20 + BAR + 8
  const fieldWidth = width - fieldLeft - 8 - BAR - 20
  const at = (from: number, to: number) => progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] })
  restRef.current = rest
  const barBottom = Animated.add(at(nav.bottom, rest), lift)
  const height = at(nav.height, BAR)
  const fade = (from: number, to: number) => progress.interpolate({ inputRange: [from, to], outputRange: [0, 1], extrapolate: 'clamp' })

  const visibleSections = category === 'all'
    ? state.sections
    : state.sections.filter((section) => section.category === category)

  const handleOpen = (entry: SearchEntry) => {
    Keyboard.dismiss()
    onOpenEntry(entry)
  }

  return (
    <View pointerEvents="box-none" style={styles.overlay} accessibilityViewIsModal onAccessibilityEscape={close}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, opacity: fade(0, 0.7) }]}>
      <ScrollView
        style={styles.flex}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 10, paddingBottom: bottomOffset + BAR + 24 },
        ]}
      >
        <Text accessibilityRole="header" style={[styles.title, { color: colors.label }]}>Search</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.chips}>
          <FilterChip label="All" selected={category === 'all'} onPress={() => setCategory('all')} />
          {SEARCH_CATEGORIES.map((cat) => (
            <FilterChip
              key={cat.key}
              label={cat.title}
              selected={category === cat.key}
              onPress={() => setCategory(cat.key)}
            />
          ))}
        </ScrollView>

        {state.partialError && (
          <View style={[styles.banner, { backgroundColor: colors.fill }]}>
            <FeatureIcon name="alert-02" size={16} color={colors.secondary} />
            <Text style={[type.footnote, styles.flex, { color: colors.secondary }]}>{state.partialError}</Text>
          </View>
        )}

        {state.status === 'idle' && (
          <View style={styles.empty}>
            <FeatureIcon name="search-01" size={28} color={colors.secondary} />
            <Text style={[type.body, { color: colors.secondary }]}>Search students, groups, sessions, lessons and concerns</Text>
          </View>
        )}

        {state.status === 'loading' && (
          <SearchResultsSkeleton />
        )}

        {state.status === 'failed' && (
          <View style={styles.empty}>
            <Text style={[type.body, { color: colors.secondary, textAlign: 'center' }]}>{state.error ?? "Couldn't search."}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Retry search"
              onPress={() => setRetryToken((t) => t + 1)}
              style={[styles.retry, { backgroundColor: colors.fill }]}
            >
              <Text style={[type.subheadline, { color: colors.label }]}>Retry</Text>
            </Pressable>
          </View>
        )}

        {state.status === 'loaded' && visibleSections.length === 0 && (
          <View style={styles.empty}>
            <Text style={[type.body, { color: colors.secondary }]}>No results</Text>
            {category !== 'all' && state.sections.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Show all categories"
                onPress={() => setCategory('all')}
                style={[styles.retry, { backgroundColor: colors.fill }]}
              >
                <Text style={[type.subheadline, { color: colors.label }]}>Show all</Text>
              </Pressable>
            )}
          </View>
        )}

        {state.status === 'loaded' && visibleSections.map((section) => (
          <View key={section.category} style={styles.section}>
            <Text accessibilityRole="header" style={[type.footnote, styles.sectionTitle, { color: colors.secondary }]}>
              {section.title}
            </Text>
            <View style={[styles.card, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
              {section.items.map((entry, idx) => (
                <Pressable
                  key={entry.key}
                  accessibilityRole="button"
                  accessibilityLabel={[entry.title, entry.detail, section.title].filter(Boolean).join(', ')}
                  onPress={() => handleOpen(entry)}
                  style={({ pressed }) => [
                    styles.row,
                    idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
                    pressed && { backgroundColor: colors.fill },
                  ]}
                >
                  <FeatureIcon name={entry.icon} size={20} color={colors.secondary} />
                  <View style={styles.flex}>
                    <Text numberOfLines={1} style={[type.body, { color: colors.label }]}>{entry.title}</Text>
                    {!!entry.detail && (
                      <Text numberOfLines={1} style={[type.footnote, { color: colors.secondary }]}>{entry.detail}</Text>
                    )}
                  </View>
                  <FeatureIcon name="chevron-right" size={16} color={colors.secondary} />
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>

      <StatusBarBlur />
      <BottomBarBlur height={overlayBottomEdge(rest, BAR)} />
      </Animated.View>

      {/* The navigation bar morphs into the return control and the Search circle into the field; close fades in. */}
      <Animated.View pointerEvents="box-none" style={[styles.barRoot, { bottom: barBottom, height }]}>
        <Animated.View style={[styles.morph, { left: at(nav.inset, 20), width: at(navWidth, BAR), height }]}>
          <GlassCapsule interactive style={styles.fill}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Return to ${prevInfo.title}`} onPress={close} hitSlop={4} style={styles.circleHit}>
              <Animated.View pointerEvents="none" style={[styles.replica, { opacity: progress.interpolate({ inputRange: [0, 0.45], outputRange: [1, 0], extrapolate: 'clamp' }) }]}>
                {barReplica}
              </Animated.View>
              <Animated.View style={{ opacity: fade(0.2, 0.65) }}>
                <FeatureIcon name={prevInfo.icon} size={19} color={colors.label} />
              </Animated.View>
            </Pressable>
          </GlassCapsule>
        </Animated.View>

        <Animated.View style={[styles.morph, { left: at(width - nav.inset - nav.height, fieldLeft), width: at(nav.height, fieldWidth), height }]}>
          <GlassCapsule interactive style={[styles.fill, styles.fieldCapsule]}>
            {/* Starts as the nav's Search glyph (23pt, label color) and settles as the field's (20pt, secondary), so
                the hand-off to the bar on close is exact. */}
            <Animated.View style={[styles.glyph, { marginLeft: at((nav.height - 23) / 2 - 14, -1.5), transform: [{ scale: at(1, 20 / 23) }] }]}>
              <Animated.View style={[styles.glyphLayer, { opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0], extrapolate: 'clamp' }) }]}>
                <FeatureIcon name="search-01" size={23} color={colors.label} />
              </Animated.View>
              <Animated.View style={[styles.glyphLayer, { opacity: fade(0, 1) }]}>
                <FeatureIcon name="search-01" size={23} color={colors.secondary} />
              </Animated.View>
            </Animated.View>
            <Animated.View style={[styles.flex, styles.fieldRow, { opacity: fade(0.35, 0.8) }]}>
              <TextInput
                ref={inputRef}
                autoFocus
                value={query}
                onChangeText={setQuery}
                placeholder="Search"
                placeholderTextColor={colors.secondary}
                returnKeyType="search"
                autoCorrect={false}
                clearButtonMode="never"
                accessibilityLabel="Search academy"
                style={[type.body, styles.input, { color: colors.label }]}
              />
              {query.length > 0 && (
                <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8}
                  onPress={() => { setQuery(''); inputRef.current?.focus() }} style={styles.clearBtn}>
                  <FeatureIcon name="cancel-01" size={16} color={colors.secondary} />
                </Pressable>
              )}
            </Animated.View>
          </GlassCapsule>
        </Animated.View>

        <Animated.View style={[styles.morph, { left: width - 20 - BAR, width: BAR, height: BAR, bottom: 0, opacity: fade(0.45, 1), transform: [{ scale: at(0.6, 1) }] }]}>
          <GlassCapsule interactive style={styles.fill}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close search" onPress={close} hitSlop={4} style={styles.circleHit}>
              <FeatureIcon name="cancel-01" size={18} color={colors.label} />
            </Pressable>
          </GlassCapsule>
        </Animated.View>
      </Animated.View>
    </View>
  )
}

/** Matches UniversalSearchOverlay grouped result sections: uppercase label + rounded card rows. */
function SearchResultsSkeleton() {
  const colors = useColors()
  return (
    <View accessible accessibilityLabel="Searching" style={styles.skeletonSections}>
      {[2, 2].map((count, section) => (
        <View key={section} style={styles.section}>
          <View style={styles.sectionTitle}>
            <BoneLine height={16} size={10} width={section === 0 ? 78 : 64} />
          </View>
          <View style={[styles.card, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
            {Array.from({ length: count }).map((_, i) => (
              <View key={i} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator }]}>
                <Bone style={styles.skeletonIcon} />
                <View style={styles.flex}>
                  <BoneLine height={20} size={14} width={i % 2 === 0 ? '62%' : '48%'} />
                  <BoneLine height={16} size={11} width="38%" />
                </View>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 30 },
  flex: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: 16, gap: 14 },
  title: { fontFamily: FONTS.pageTitle, fontSize: 28, lineHeight: 34, includeFontPadding: false, paddingHorizontal: 4 },
  bleed: { marginHorizontal: -16 },
  chips: { paddingHorizontal: 16, gap: 8, alignItems: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14 },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 48, paddingHorizontal: 24 },
  retry: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999 },
  section: { gap: 6 },
  sectionTitle: { paddingHorizontal: 8, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  card: { borderRadius: 20, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 54 },
  barRoot: { position: 'absolute', left: 0, right: 0 },
  morph: { position: 'absolute', bottom: 0 },
  fill: { flex: 1 },
  replica: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 5, gap: 4 },
  circleHit: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  fieldCapsule: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, overflow: 'hidden' },
  fieldRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  glyph: { width: 23, height: 23 },
  glyphLayer: { position: 'absolute', top: 0, left: 0 },
  input: { flex: 1, minWidth: 0, paddingVertical: 0 },
  clearBtn: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  skeletonSections: { gap: 14 },
  skeletonIcon: { width: 20, height: 20, borderRadius: 6 },
})
