import { DIVIDER } from '../../design/divider.ts'
import { useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useThemeColors } from '../../design/colors.ts'
import { Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { Standing, StandingTier } from './contract.ts'
import { initials, standingSummary } from './present.ts'

/** A student's initials in a neutral circle; staff student views never show profile pictures. */
export function Initials({ name, size = 40 }: { name: string; size?: number }) {
  const theme = useTheme()
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.fill }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text variant={size >= 56 ? 'cardTitle' : 'label'} allowFontScaling={false} color={theme.muted} style={size >= 56 ? { fontSize: size * 0.32, lineHeight: size * 0.42 } : undefined}>
        {initials(name)}
      </Text>
    </View>
  )
}

export type Tone = 'good' | 'warn' | 'bad' | 'muted'

export function useTone() {
  const theme = useTheme()
  const colors = useThemeColors()
  return (tone: Tone) => (tone === 'good' ? theme.accentText : tone === 'bad' ? theme.danger : tone === 'warn' ? colors.orange : theme.muted)
}

/** A small status capsule (Active, Suspended, Archived). */
export function Badge({ text, tone }: { text: string; tone: Tone }) {
  const color = useTone()(tone)
  return (
    <View style={styles.badge}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: 0.14, borderRadius: 10 }]} />
      <Text variant="label" color={color}>{text}</Text>
    </View>
  )
}

/** A plain value as a neutral capsule, e.g. the row's group when the list is filtered by group. `shrink` lets a long value truncate. */
export function ValueBadge({ text, shrink }: { text: string; shrink?: boolean }) {
  const theme = useTheme()
  return (
    <View style={[styles.badge, shrink ? styles.valueShrink : styles.valueFixed, { backgroundColor: theme.fill }]}>
      <Text variant="label" color={theme.muted} numberOfLines={1}>{text}</Text>
    </View>
  )
}

/** "2nd Sec" with the ordinal suffix raised; other names as they are. */
export function LevelText({ name, color, size = 12 }: { name: string; color: string; size?: number }) {
  const match = /^(\d+)(st|nd|rd|th) (.+)$/.exec(name)
  if (!match) return <Text variant="label" color={color} numberOfLines={1}>{name}</Text>
  return (
    <View style={styles.level} accessible accessibilityLabel={name}>
      <Text variant="label" color={color} style={{ fontSize: size }}>{match[1]}</Text>
      <Text variant="label" color={color} style={{ fontSize: size * 0.62, lineHeight: size * 0.8 }}>{match[2]}</Text>
      <Text variant="label" color={color} style={{ fontSize: size }}>{` ${match[3]}`}</Text>
    </View>
  )
}

/** The level as a neutral capsule (superscript ordinal). */
export function LevelBadge({ name }: { name: string }) {
  const theme = useTheme()
  return (
    <View style={[styles.badge, { backgroundColor: theme.fill }]}>
      <LevelText name={name} color={theme.muted} />
    </View>
  )
}

/** The web palette chips per tier (Tailwind 100/900 light, 950/100 dark). */
const TIER_COLORS: Record<StandingTier, { light: [string, string]; dark: [string, string] }> = {
  'A+': { light: ['#dcfce7', '#14532d'], dark: ['rgba(5,46,22,0.7)', '#dcfce7'] },
  A: { light: ['#ccfbf1', '#134e4a'], dark: ['rgba(4,47,46,0.7)', '#ccfbf1'] },
  B: { light: ['#dbeafe', '#1e3a8a'], dark: ['rgba(23,37,84,0.7)', '#dbeafe'] },
  C: { light: ['#fef3c7', '#78350f'], dark: ['rgba(69,26,3,0.7)', '#fef3c7'] },
  D: { light: ['#ffedd5', '#7c2d12'], dark: ['rgba(67,20,7,0.7)', '#ffedd5'] },
  F: { light: ['#fee2e2', '#7f1d1d'], dark: ['rgba(69,10,10,0.7)', '#fee2e2'] },
}
const TREND_ICON: Partial<Record<Standing['trend'], string>> = { up: 'arrow-up-01', up_fast: 'arrow-up-double', down: 'arrow-down-01', down_fast: 'arrow-down-double' }

/** The standing as its tier letter ("A") in the web's tier color with the trend chevrons, or "In progress". */
export function StandingBadge({ standing }: { standing: Standing }) {
  const theme = useTheme()
  const label = standingSummary(standing)
  if (standing.tier === null) {
    return (
      <View style={[styles.badge, { backgroundColor: theme.fill }]} accessible accessibilityLabel={label}>
        <Text variant="label" color={theme.muted}>In progress</Text>
      </View>
    )
  }
  const [background, color] = TIER_COLORS[standing.tier][theme.dark ? 'dark' : 'light']
  const icon = TREND_ICON[standing.trend]
  return (
    <View style={[styles.badge, styles.standing, { backgroundColor: background }]} accessible accessibilityLabel={label}>
      <Text variant="label" color={color}>{standing.tier}</Text>
      {icon && <FeatureIcon name={icon} size={13} color={color} />}
    </View>
  )
}

/** The web label palette (Tailwind 500) for dots on React Native surfaces. */
export const LABEL_COLORS: Record<string, string> = {
  gray: '#71717a', red: '#ef4444', orange: '#f97316', amber: '#f59e0b', green: '#22c55e', teal: '#14b8a6', blue: '#3b82f6', indigo: '#6366f1', violet: '#8b5cf6', pink: '#ec4899',
}

/** A label as a neutral capsule with its color dot. */
export function LabelChip({ label }: { label: { name: string; color: string } }) {
  const theme = useTheme()
  return (
    <View style={[styles.badge, styles.labelChip, { backgroundColor: theme.fill }]} accessibilityLabel={`Label ${label.name}`}>
      <View style={[styles.dot, { backgroundColor: LABEL_COLORS[label.color] ?? LABEL_COLORS.gray }]} />
      <Text variant="label" color={theme.muted} numberOfLines={1}>{label.name}</Text>
    </View>
  )
}

const STRIP_GAP = 6
const MAX_DOTS = 3

/**
 * A row's labels on one line. The chips that fit are shown in order; the rest collapse into one badge with their
 * color dots and a count, so a crowded row never clips a chip mid-word. `compact` always shows just that badge.
 */
export function LabelStrip({ labels, compact }: { labels: readonly { id: string; name: string; color: string }[]; compact?: boolean }) {
  const [width, setWidth] = useState(0)
  const [sizes, setSizes] = useState<Record<string, number>>({})
  const [reserve, setReserve] = useState(0)
  if (!labels.length) return null
  // Compact: only the color dots and the count, however much room there is.
  if (compact) return <LabelOverflow labels={labels} more={false} />
  const measured = width > 0 && reserve > 0 && labels.every((label) => sizes[label.id] != null)
  let shown = labels.length
  if (measured) {
    const span = (count: number) => labels.slice(0, count).reduce((sum, label) => sum + sizes[label.id] + STRIP_GAP, 0)
    if (span(labels.length) - STRIP_GAP > width) {
      shown = 0
      while (shown < labels.length && span(shown + 1) + reserve <= width) shown += 1
    }
  }
  const hidden = labels.slice(shown)
  return (
    <View style={styles.strip} onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))}>
      {/* Off-screen copies size each chip and the widest overflow badge, so the split never depends on a clipped row. */}
      <View style={styles.measure} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {labels.map((label) => (
          <View key={label.id} onLayout={(e) => {
            const w = Math.ceil(e.nativeEvent.layout.width)
            setSizes((current) => (current[label.id] === w ? current : { ...current, [label.id]: w }))
          }}>
            <LabelChip label={label} />
          </View>
        ))}
        <View onLayout={(e) => setReserve(Math.ceil(e.nativeEvent.layout.width))}>
          <LabelOverflow labels={labels} more />
        </View>
      </View>
      {(measured ? labels.slice(0, shown) : labels).map((label) => <LabelChip key={label.id} label={label} />)}
      {measured && hidden.length > 0 && <LabelOverflow labels={hidden} more={shown > 0} />}
    </View>
  )
}

/** The labels a row has no room for: their dots and how many. */
function LabelOverflow({ labels, more }: { labels: readonly { name: string; color: string }[]; more: boolean }) {
  const theme = useTheme()
  return (
    <View style={[styles.badge, styles.labelChip, { backgroundColor: theme.fill }]} accessible
      accessibilityLabel={`${more ? `${labels.length} more labels` : `${labels.length} labels`}: ${labels.map((l) => l.name).join(', ')}`}>
      <View style={styles.dots}>
        {labels.slice(0, MAX_DOTS).map((label, index) => (
          <View key={index} style={[styles.dot, { backgroundColor: LABEL_COLORS[label.color] ?? LABEL_COLORS.gray }]} />
        ))}
      </View>
      <Text variant="label" color={theme.muted} numberOfLines={1}>{more ? `+${labels.length}` : labels.length}</Text>
    </View>
  )
}

/** A rounded group of rows with hairlines, as the reference cards. */
export function Group({ children }: { children: ReactNode }) {
  const theme = useTheme()
  const rows = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean)
  return (
    <View style={[styles.group, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {rows.map((row, i) => (
        <View key={i}>
          {i > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
          {row}
        </View>
      ))}
    </View>
  )
}

/** A label and value line (Name, Code, Program). */
export function Field({ label, value }: { label: string; value: string }) {
  const theme = useTheme()
  return (
    <View style={styles.field} accessible accessibilityLabel={`${label}, ${value}`}>
      <Text variant="callout" color={theme.muted}>{label}</Text>
      <Text variant="title" style={styles.value}>{value}</Text>
    </View>
  )
}

/** A tappable line in a group: an icon, a title, optional trailing text and a chevron or icon. */
export function ActionLine({ title, icon, detail, onPress, tone, disabled, trailingIcon }: {
  title: string; icon?: string; detail?: string | null; onPress: () => void; tone?: 'danger' | 'accent'; disabled?: boolean; trailingIcon?: string | null
}) {
  const theme = useTheme()
  const color = tone === 'danger' ? theme.danger : tone === 'accent' ? theme.accentText : theme.text
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[title, detail].filter(Boolean).join(', ')} accessibilityState={{ disabled: !!disabled }}
      disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.line, pressed && { backgroundColor: theme.fill }, disabled && { opacity: 0.45 }]}>
      {icon && <FeatureIcon name={icon} size={20} color={tone ? color : theme.muted} />}
      <Text variant="title" color={color} style={styles.flex}>{title}</Text>
      {!!detail && <Text variant="callout" color={theme.muted}>{detail}</Text>}
      {/* Commands (a tone) act in place; destinations show the chevron. */}
      {trailingIcon !== null && !(tone && trailingIcon === undefined) && <FeatureIcon name={trailingIcon ?? 'chevron-right'} size={trailingIcon ? 20 : 16} color={theme.muted} />}
    </Pressable>
  )
}

/** A chip button under the profile header (Details, Learning, Report). */
export function Chip({ title, icon, onPress }: { title: string; icon: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress}
      style={({ pressed }) => [styles.chip, { borderColor: theme.border, backgroundColor: theme.card }, pressed && { backgroundColor: theme.fill }]}>
      <FeatureIcon name={icon} size={18} color={theme.accentText} />
      <Text variant="button" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{title}</Text>
    </Pressable>
  )
}

export const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  badge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10, alignSelf: 'center' },
  standing: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  valueShrink: { flexShrink: 1, minWidth: 0 },
  valueFixed: { flexShrink: 0 },
  level: { flexDirection: 'row', alignItems: 'flex-start' },
  labelChip: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  strip: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: STRIP_GAP, overflow: 'hidden' },
  measure: { position: 'absolute', left: 0, top: 0, width: 2000, flexDirection: 'row', alignItems: 'flex-start', gap: STRIP_GAP, opacity: 0 },
  group: { borderRadius: 20, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth * 2 },
  hairline: DIVIDER,
  field: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13, minHeight: 50, flexWrap: 'wrap' },
  value: { flex: 1, textAlign: 'right', minWidth: 120 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13, minHeight: 52 },
  flex: { flex: 1, minWidth: 0 },
  chip: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, paddingHorizontal: 10, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth * 2 },
})
