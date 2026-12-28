import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { Text } from '../../design/components.tsx'
import { Popup } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { useTeachingPalette } from './palette.ts'

/** Calendar-style grouped form pieces shared by the schedule and group editors. */
export function FormCard({ children }: { children: ReactNode }) {
  const colors = useColors()
  return <View style={[formStyles.card, { backgroundColor: colors.tile }]}>{children}</View>
}

export function FormDivider() {
  const colors = useColors()
  return <View style={[formStyles.divider, { backgroundColor: colors.separator }]} />
}

/** A label on the left and the chosen value on the right, opening a menu of options. */
export function FormMenuRow<T extends string | number>({ label, value, options, current, onPick }: {
  label: string; value: string | null; options: readonly { key: T; title: string }[]; current: T | null; onPick: (key: T) => void
}) {
  const colors = useColors()
  const palette = useTeachingPalette()
  return (
    <Popup accessibilityLabel={`${label}, ${value ?? 'Choose'}`}
      items={options.map((o) => ({ key: String(o.key), title: o.title, checked: o.key === current, onPress: () => onPick(o.key) }))}>
      <View style={formStyles.row}>
        <Text style={[formStyles.body, { color: colors.label }]}>{label}</Text>
        <View style={formStyles.value}>
          <Text numberOfLines={1} style={[formStyles.body, formStyles.valueText, { color: value ? colors.secondary : palette.accent }]}>{value ?? 'Choose'}</Text>
          <FeatureIcon name="arrow-up-down" size={14} color={colors.secondary} />
        </View>
      </View>
    </Popup>
  )
}

/** A full-width destructive action in its own card. */
export function FormDestructiveRow({ title, disabled, onPress }: { title: string; disabled?: boolean; onPress: () => void }) {
  const colors = useColors()
  return (
    <FormCard>
      <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
        style={({ pressed }) => [formStyles.row, formStyles.center, pressed && { backgroundColor: colors.fill }, disabled && { opacity: 0.5 }]}>
        <Text style={[formStyles.body, { color: colors.red }]}>{title}</Text>
      </Pressable>
    </FormCard>
  )
}

export const formStyles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  message: { fontSize: 15, lineHeight: 20, marginHorizontal: 6 },
  card: { borderRadius: 22, overflow: 'hidden' },
  title: { fontSize: 20, fontWeight: '600', minHeight: 56, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 52, paddingHorizontal: 16 },
  center: { justifyContent: 'center' },
  value: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, minWidth: 0 },
  valueText: { flexShrink: 1 },
  inlineInput: { flex: 1, textAlign: 'right', minHeight: 52 },
  body: { fontSize: 16 },
  divider: { height: StyleSheet.hairlineWidth, marginStart: 16 },
})
