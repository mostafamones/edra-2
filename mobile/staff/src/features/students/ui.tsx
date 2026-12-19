import { DIVIDER } from '../../design/divider.ts'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useThemeColors } from '../../design/colors.ts'
import { Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { initials } from './present.ts'

/** A student's initials in the soft accent circle; staff student views never show profile pictures. */
export function Initials({ name, size = 40 }: { name: string; size?: number }) {
  const theme = useTheme()
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.soft }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text variant={size >= 56 ? 'cardTitle' : 'label'} allowFontScaling={false} color={theme.accentText} style={size >= 56 ? { fontSize: size * 0.32, lineHeight: size * 0.42 } : undefined}>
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
  group: { borderRadius: 20, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth * 2 },
  hairline: DIVIDER,
  field: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13, minHeight: 50, flexWrap: 'wrap' },
  value: { flex: 1, textAlign: 'right', minWidth: 120 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13, minHeight: 52 },
  flex: { flex: 1, minWidth: 0 },
  chip: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, paddingHorizontal: 10, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth * 2 },
})
