import { DIVIDER } from '../../design/divider.ts'
import { useEffect, useRef, type ComponentRef, type ReactNode } from 'react'
import { Pressable, StyleSheet, TextInput, View, type ColorValue } from 'react-native'
import { Bone, InlineBone, SkeletonRows, Text } from '../../design/components.tsx'
import { GlassCapsule } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { useTeachingPalette } from './palette.ts'
import { LevelBadge } from '../students/ui.tsx'
import type { ScheduleAudience } from './schedules.ts'

/** Teaching's views: the order of the switcher. */
export type TeachingView = 'agenda' | 'groups' | 'schedules' | 'history'
export const VIEWS: readonly { key: TeachingView; title: string }[] = [
  { key: 'agenda', title: 'Agenda' },
  { key: 'groups', title: 'Groups' },
  { key: 'schedules', title: 'Schedules' },
  { key: 'history', title: 'History' },
]

/** The Teaching view switcher (all four, or the `views` given): a segmented control with tab semantics. */
export function ViewSwitcher({ value, onChange, views = VIEWS.map((v) => v.key) }: { value: TeachingView; onChange: (view: TeachingView) => void; views?: readonly TeachingView[] }) {
  const colors = useColors()
  return (
    <View accessibilityRole="tablist" style={[styles.segments, { backgroundColor: colors.fill }]}>
      {VIEWS.filter(({ key }) => views.includes(key)).map(({ key, title }) => {
        const selected = key === value
        return (
          <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => onChange(key)}
            style={[styles.segment, selected && [styles.selected, { backgroundColor: colors.tile }]]}>
            {/* Downscaling keeps every view's title on one line on narrow screens and with larger text. */}
            <Text variant="callout" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} color={colors.label} style={selected ? styles.strong : styles.segmentMedium}>{title}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** Search with an optional compact trailing action (Groups' and Schedules' "+ New"), on one line. */
export function SearchRow({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <View style={styles.searchRow}>
      <View style={styles.flex}>{children}</View>
      {action}
    </View>
  )
}

/** The compact create action beside a search field: Hugeicons plus and "New", named in full for accessibility. */
export function NewButton({ label, onPress }: { label: string; onPress: () => void }) {
  const colors = useColors()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6}
      style={({ pressed }) => [styles.newButton, { backgroundColor: colors.fill, opacity: pressed ? 0.6 : 1 }]}>
      <FeatureIcon name="add-01" size={18} color={colors.accentText} />
      <Text variant="callout" color={colors.accentText}>New</Text>
    </Pressable>
  )
}

export function SearchField({ value, onChange, label, focusRequest = 0, glass }: {
  value: string; onChange: (text: string) => void; label: string; focusRequest?: number
  /** Liquid Glass (iOS 26; the material capsule before it, the filled field elsewhere). */
  glass?: boolean
}) {
  const colors = useColors()
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const handled = useRef(0)
  // The shell's Search button raises `focusRequest`; focus once per request, after the tab has shown.
  useEffect(() => {
    if (focusRequest <= handled.current) return
    handled.current = focusRequest
    const timer = setTimeout(() => input.current?.focus(), 300)
    return () => clearTimeout(timer)
  }, [focusRequest])
  const content = (
    <>
      <FeatureIcon name="search-01" size={18} color={colors.secondary} />
      <TextInput ref={input} value={value} onChangeText={onChange} placeholder={label} accessibilityLabel={label} placeholderTextColor={colors.secondary as string}
        autoCorrect={false} autoCapitalize="none" clearButtonMode="while-editing" returnKeyType="search" style={[type.field, styles.input, { color: colors.label }]} />
    </>
  )
  if (glass) return <GlassCapsule interactive style={[styles.search, styles.glassSearch]}>{content}</GlassCapsule>
  return <View style={[styles.search, { backgroundColor: colors.fill }]}>{content}</View>
}

/** A section title with an optional trailing count. */
/**
 * A section heading 8 pt above its content and ~22 pt below the previous section. `gap` is the parent's flex gap,
 * when it has one, so the heading's own margins don't stack on it.
 */
export function SectionTitle({ title, detail, trailing, gap = 0, top }: {
  title: string; detail?: string; trailing?: ReactNode; gap?: number
  /** Overrides the top margin (0 directly under a page's filters). */
  top?: number
}) {
  const colors = useColors()
  const theme = useTheme()
  return (
    <View style={[styles.sectionLine, gap ? { marginTop: Math.max(0, SECTION_TOP - gap), marginBottom: SECTION_BOTTOM - gap } : null, top !== undefined && { marginTop: top }]}>
      <Text variant="section" accessibilityRole="header" color={theme.heading} style={styles.flex}>{title}</Text>
      {!!detail && <Text variant="small" color={colors.secondary}>{detail}</Text>}
      {trailing}
    </View>
  )
}

/** Rows on one elevated tile, separated by hairlines. */
export function Tile({ children }: { children: ReactNode }) {
  const colors = useColors()
  const rows = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean)
  return (
    <View style={[styles.tile, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
      {rows.map((row, i) => (
        <View key={i}>
          {i > 0 && <View style={[styles.hairline, { backgroundColor: colors.separator }]} />}
          {row}
        </View>
      ))}
    </View>
  )
}

/** A row; only rows with a destination are buttons and show the chevron. */
export function Row({ title, detail, extra, meta, leading, trailing, onPress, label }: {
  title: string; detail?: string | null; extra?: string | null
  /** A line of badges and text under the title, after `detail`. */
  meta?: ReactNode
  leading?: ReactNode; trailing?: ReactNode; onPress?: () => void; label?: string
}) {
  const colors = useColors()
  const body = (
    <>
      {leading}
      <View style={styles.text}>
        <Text variant="title" numberOfLines={2}>{title}</Text>
        {!!detail && <Text variant="small" numberOfLines={2} color={colors.secondary}>{detail}</Text>}
        {!!extra && <Text variant="small" numberOfLines={2} color={colors.secondary}>{extra}</Text>}
        {meta}
      </View>
      {trailing}
      {onPress && <FeatureIcon name="chevron-right" size={16} color={colors.secondary} />}
    </>
  )
  const name = label ?? [title, detail, extra].filter(Boolean).join(', ')
  if (!onPress) return <View accessible accessibilityLabel={name} style={styles.row}>{body}</View>
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.fill }]}>
      {body}
    </Pressable>
  )
}

export function LiveBadge() {
  const palette = useTeachingPalette()
  return (
    <View style={styles.badge} accessible={false}>
      <View style={[styles.dot, { backgroundColor: palette.accent }]} />
      <Text style={[styles.badgeText, { color: palette.accent }]}>Live</Text>
    </View>
  )
}

/** "Live" as a tinted pill beside the plain badges (a page's identity facts). */
export function LivePill() {
  const theme = useTheme()
  return (
    <View style={[metaStyles.badge, { backgroundColor: theme.soft }]} accessible={false}>
      <View style={[styles.dot, { backgroundColor: theme.accentText }]} />
      <Text variant="label" color={theme.accentText} numberOfLines={1}>Live</Text>
    </View>
  )
}

export function Tag({ text, tint }: { text: string; tint: ColorValue }) {
  return (
    <View style={styles.tag}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: tint, opacity: 0.14, borderRadius: 10 }]} />
      <Text style={[styles.tagText, { color: tint }]}>{text}</Text>
    </View>
  )
}

export function Empty({ text, action, onAction }: { text: string; action?: string; onAction?: () => void }) {
  const colors = useColors()
  const palette = useTeachingPalette()
  return (
    <View style={styles.empty}>
      <Text style={[styles.body, { color: colors.secondary, textAlign: 'center' }]}>{text}</Text>
      {action && onAction && (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8}><Text style={[styles.body, styles.strong, { color: palette.accent }]}>{action}</Text></Pressable>
      )}
    </View>
  )
}

export function Pending({ label }: { label: string }) {
  return <SkeletonRows rows={4} label={label} />
}

/** A full-width button: `prominent` is the Edra green primary action; `destructive` uses the system red. */
export function ActionButton({ title, onPress, prominent, destructive, disabled, busy }: {
  title: string; onPress: () => void; prominent?: boolean; destructive?: boolean; disabled?: boolean; busy?: boolean
}) {
  const colors = useColors()
  const palette = useTeachingPalette()
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [styles.action, { backgroundColor: prominent ? palette.brand : colors.tile, borderColor: prominent ? 'transparent' : colors.separator }, (disabled || pressed) && { opacity: disabled ? 0.4 : 0.7 }]}>
      {busy ? <InlineBone width={76} height={14} radius={7} label={`${title}, in progress`} /> : (
        <Text style={[styles.body, styles.strong, { color: prominent ? '#FFFFFF' : destructive ? colors.red : palette.accent }]}>{title}</Text>
      )}
    </Pressable>
  )
}

export { hm, WEEKDAYS_SHORT } from './format.ts'

const SECTION_TOP = 22
const SECTION_BOTTOM = 8

export const styles = StyleSheet.create({
  segments: { flexDirection: 'row', borderRadius: 22, padding: 3 },
  segment: { flex: 1, minHeight: 36, borderRadius: 19, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  selected: { shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  segmentMedium: { fontWeight: '500' },
  strong: { fontWeight: '600' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 22, paddingHorizontal: 12, minHeight: 42 },
  glassSearch: { minHeight: 46, paddingHorizontal: 14 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  newButton: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 42, paddingHorizontal: 14, borderRadius: 21 },
  input: { flex: 1, fontSize: 16, paddingVertical: 10 },
  sectionLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: SECTION_TOP, marginBottom: SECTION_BOTTOM, marginHorizontal: 4 },
  section: { fontSize: 18, lineHeight: 23, fontWeight: '600', flex: 1 },
  tile: { borderRadius: 20, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth * 2 },
  flex: { flex: 1, minWidth: 0 },
  hairline: DIVIDER,
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 16, lineHeight: 21, fontWeight: '600' },
  small: { fontSize: 14, lineHeight: 19 },
  body: { fontSize: 16, lineHeight: 21 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontSize: 13, fontWeight: '600' },
  tag: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, alignSelf: 'flex-start' },
  tagText: { fontSize: 12, fontWeight: '600' },
  empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40, gap: 10 },
  action: { minHeight: 50, borderRadius: 25, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
})

/**
 * A schedule's who-and-when line: the level badge, then a group icon badge (a schedule for one group; the name stays
 * spoken only) or a track badge with its name (a whole track), then the text. A level badge alone means the whole grade.
 */
export function ScheduleMeta({ level, audience, text, lines = 1, named, children }: {
  level: string | null; audience: ScheduleAudience; text?: string | null; lines?: number
  /** Show a group's name beside its icon (the schedule page, where there is room and no list title to repeat). */
  named?: boolean
  /** More badges after the audience. */
  children?: ReactNode
}) {
  const theme = useTheme()
  if (!level && !audience && !text && !children) return null
  return (
    <View style={[metaStyles.meta, named && metaStyles.wrap]}>
      {level && <LevelBadge name={level} />}
      {audience && (
        <View style={[metaStyles.badge, { backgroundColor: theme.fill }]} accessible
          accessibilityLabel={audience.kind === 'group' ? `Group${audience.name ? ` ${audience.name}` : ''}` : `Track ${audience.name}`}>
          <FeatureIcon name={audience.kind === 'group' ? 'user-group' : 'git-branch'} size={12} color={theme.muted} />
          {(named || audience.kind === 'track') && audience.name && <Text variant="label" color={theme.muted} numberOfLines={1} style={metaStyles.badgeText}>{audience.name}</Text>}
        </View>
      )}
      {children}
      {text && <Text variant="small" numberOfLines={lines} color={theme.muted} style={metaStyles.text}>{text}</Text>}
    </View>
  )
}

/** A neutral fact badge (Weekly, Optional) drawn exactly like the level badge. */
export function PlainBadge({ text }: { text: string }) {
  const theme = useTheme()
  return (
    <View style={[metaStyles.badge, { backgroundColor: theme.fill }]}>
      <Text variant="label" color={theme.muted} numberOfLines={1}>{text}</Text>
    </View>
  )
}

/** A neutral fact badge with a leading icon (a track, a group), drawn like the level badge. */
export function IconBadge({ icon, text, label }: { icon: string; text: string; label?: string }) {
  const theme = useTheme()
  return (
    <View style={[metaStyles.badge, { backgroundColor: theme.fill }]} accessible accessibilityLabel={label ?? text}>
      <FeatureIcon name={icon} size={12} color={theme.muted} />
      <Text variant="label" color={theme.muted} numberOfLines={1} style={metaStyles.badgeText}>{text}</Text>
    </View>
  )
}

const metaStyles = StyleSheet.create({
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0, marginTop: 3 },
  // The label line height (16) plus the level badge's padding, so an icon-only group badge stands as tall as the level.
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 3, minHeight: 22, borderRadius: 10, alignSelf: 'center', flexShrink: 1, minWidth: 0 },
  badgeText: { flexShrink: 1, maxWidth: 140 },
  text: { flexShrink: 1 },
  wrap: { flexWrap: 'wrap', rowGap: 6, marginTop: 0 },
})
