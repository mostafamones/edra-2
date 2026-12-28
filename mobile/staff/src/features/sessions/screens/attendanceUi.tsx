// The attendance page and sheets on the current design system: web-derived theme tokens, Figtree/Poppins type,
// 20 pt bordered tiles with hairline rows (as Teaching), tinted status pills and skeletons in the content's geometry.
import { Children, Fragment, type ReactNode } from 'react'
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useThemeColors } from '../../../design/colors.ts'
import { Bone, InlineBone, Text } from '../../../design/components.tsx'
import { DIVIDER } from '../../../design/divider.ts'
import { useTheme } from '../../../design/theme.ts'
import type { AttendanceStatus } from '../contract.ts'
import { initials, rosterStatus, statusTone, type StatusTone } from './attendance.ts'

export function useToneColor() {
  const theme = useTheme()
  const colors = useThemeColors()
  return (tone: StatusTone): string => {
    switch (tone) {
      case 'accent':
        return theme.accentText
      case 'warning':
        return colors.orange
      case 'danger':
        return theme.danger
      case 'info':
        return colors.blue
      default:
        return theme.muted
    }
  }
}

/** A status on a 14% tint of its tone, as the web attendance badges. */
export function StatusPill({ status }: { status: AttendanceStatus }) {
  const tone = useToneColor()(statusTone(status))
  return (
    <View style={styles.pill}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: tone, opacity: 0.14 }]} />
      <Text variant="label" color={tone} numberOfLines={1} style={styles.strong}>{rosterStatus(status)}</Text>
    </View>
  )
}

/** Initials in a filled circle (the roster has no portraits). Decorative: the row names the student. */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const theme = useTheme()
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants"
      style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.fill }]}>
      <Text variant={size >= 52 ? 'title' : 'label'} color={theme.muted}>{initials(name)}</Text>
    </View>
  )
}

/** A section heading in the heading tone with an optional trailing detail (Teaching's `SectionTitle`). */
export function GroupTitle({ title, detail }: { title: string; detail?: string }) {
  const theme = useTheme()
  return (
    <View style={styles.groupTitle}>
      <Text variant="section" accessibilityRole="header" color={theme.heading} style={styles.flex}>{title}</Text>
      {!!detail && <Text variant="small" color={theme.muted}>{detail}</Text>}
    </View>
  )
}

/** Rows on one bordered tile, split by hairlines. Falsy children are skipped. */
export function GroupTile({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme()
  const rows = Children.toArray(children)
  if (rows.length === 0) return null
  return (
    <View style={[styles.tile, { backgroundColor: theme.card, borderColor: theme.border }, style]}>
      {rows.map((row, i) => (
        <Fragment key={i}>
          {i > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
          {row}
        </Fragment>
      ))}
    </View>
  )
}

/** Label leading, value trailing (muted, tabular when numeric), read as one element. */
export function InfoRow({ label, value, tone }: { label: string; value: string; tone?: string }) {
  const theme = useTheme()
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}, ${value}`}>
      <Text variant="body" style={styles.flex}>{label}</Text>
      <Text variant="body" color={tone ?? theme.muted} style={styles.digits}>{value}</Text>
    </View>
  )
}

/** A whole-row button in a tile (e.g. Mark rest absent). */
export function ActionRow({ title, onPress, destructive, disabled }: { title: string; onPress: () => void; destructive?: boolean; disabled?: boolean }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.fill }, disabled && styles.off]}>
      <Text variant="button" color={destructive ? theme.danger : theme.accentText}>{title}</Text>
    </Pressable>
  )
}

/** Full-width pill button. `prominent` is the Edra green primary; `busy` keeps the size and shows a skeleton. */
export function ActionButton({ title, onPress, prominent, disabled, busy, style }: {
  title: string; onPress: () => void; prominent?: boolean; disabled?: boolean; busy?: boolean; style?: StyleProp<ViewStyle>
}) {
  const theme = useTheme()
  const onFill = theme.dark ? '#000000' : theme.onAccent
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
      disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: prominent ? theme.accent : theme.fill }, (disabled || pressed) && { opacity: disabled ? 0.4 : 0.75 }, style]}>
      {busy ? <InlineBone width={76} height={14} radius={7} /> : (
        <Text variant="button" numberOfLines={1} color={prominent ? onFill : theme.accentText}>{title}</Text>
      )}
    </Pressable>
  )
}

/** The attendance page while its sheet loads: the summary card, the filter pills and grouped roster rows. */
export function AttendanceSkeleton({ label }: { label: string }) {
  const theme = useTheme()
  return (
    <View style={styles.skeleton} accessible accessibilityLabel={label}>
      <View style={[styles.tile, styles.summaryBone, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Bone style={{ width: '46%', height: 18, borderRadius: 7 }} />
        <Bone style={{ width: '100%', height: 8, borderRadius: 4 }} />
        <View style={styles.boneStats}>
          {[0, 1, 2, 3].map((i) => <Bone key={i} style={{ flex: 1, height: 40, borderRadius: 12 }} />)}
        </View>
      </View>
      <View style={styles.bonePills}>
        <Bone style={{ width: 118, height: 36, borderRadius: 18 }} />
        <Bone style={{ width: 118, height: 36, borderRadius: 18 }} />
      </View>
      <View style={[styles.tile, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {[0.62, 0.48, 0.7, 0.55, 0.66].map((width, i) => (
          <Fragment key={i}>
            {i > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
            <View style={styles.boneRow}>
              <Bone style={{ width: 40, height: 40, borderRadius: 20 }} />
              <View style={styles.boneLines}>
                <Bone style={{ width: `${width * 100}%`, height: 14, borderRadius: 6 }} />
                <Bone style={{ width: '34%', height: 11, borderRadius: 5 }} />
              </View>
              <Bone style={{ width: 64, height: 22, borderRadius: 11 }} />
            </View>
          </Fragment>
        ))}
      </View>
    </View>
  )
}

/** Grouped info rows while a sheet's data loads. */
export function TileSkeleton({ rows = 4, label }: { rows?: number; label: string }) {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel={label} style={[styles.tile, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {Array.from({ length: rows }).map((_, i) => (
        <Fragment key={i}>
          {i > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
          <View style={styles.row}>
            <Bone style={{ width: '40%', height: 14, borderRadius: 6 }} />
            <View style={styles.flex} />
            <Bone style={{ width: 28, height: 14, borderRadius: 6 }} />
          </View>
        </Fragment>
      ))}
    </View>
  )
}

export const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  strong: { fontWeight: '600' },
  digits: { fontVariant: ['tabular-nums'] },
  off: { opacity: 0.4 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, minHeight: 24, borderRadius: 12, overflow: 'hidden', justifyContent: 'center', flexShrink: 0 },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  groupTitle: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 22, marginBottom: 8, marginHorizontal: 4 },
  tile: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  hairline: DIVIDER,
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16, paddingVertical: 12 },
  button: { minHeight: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, alignSelf: 'stretch' },
  skeleton: { paddingHorizontal: 16, paddingTop: 12, gap: 12 },
  summaryBone: { padding: 16, gap: 14 },
  boneStats: { flexDirection: 'row', gap: 8 },
  bonePills: { flexDirection: 'row', gap: 8 },
  boneRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 64 },
  boneLines: { flex: 1, gap: 7 },
})
