import { DIVIDER } from '../../design/divider.ts'
import type { ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Notice, SecondaryButton, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { PendingCommand } from './models.ts'

export type CouponsPlatform = Pick<SessionsPlatform, 'Header' | 'Sheet' | 'present' | 'useBottomInset'>

/** One row of a grouped list (the Students directory shell): rounded first and last rows, hairlines between. */
export function GroupedRow({ first, last, children, onPress, label, disabled }: {
  first: boolean; last: boolean; children: ReactNode; onPress?: () => void; label: string; disabled?: boolean
}) {
  const theme = useTheme()
  const content = <View style={styles.row}>{children}</View>
  return (
    <View style={[styles.shell, { backgroundColor: theme.card, borderColor: theme.border }, first && styles.first, last && styles.last]}>
      {!first && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
      {onPress ? (
        <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
          style={({ pressed }) => [pressed && { backgroundColor: theme.fill }]}>{content}</Pressable>
      ) : <View accessible accessibilityLabel={label}>{content}</View>}
    </View>
  )
}

/** Horizontal filter capsules (the Learning access filters). */
export function FilterPills<K extends string>({ items, value, onChange }: { items: readonly { key: K; title: string }[]; value: K; onChange: (key: K) => void }) {
  const theme = useTheme()
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={styles.bleed}>
      {items.map((f) => {
        const on = value === f.key
        return (
          <Pressable key={f.key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onChange(f.key)}
            style={[styles.filter, { backgroundColor: on ? theme.soft : theme.fill }]}>
            <Text variant="callout" color={on ? theme.accentText : theme.text}>{f.title}</Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

/** An unconfirmed command: Retry resends the same request; Discard forgets it (it may still have applied). */
export function PendingNotice({ pending, busy, onRetry, onDiscard }: { pending: PendingCommand; busy: boolean; onRetry: () => void; onDiscard: () => void }) {
  return (
    <View style={styles.pending}>
      <Notice icon="cloud-off" tone="warning" title={`Couldn't confirm: ${pending.label}`} action={busy ? undefined : 'Retry'} onAction={onRetry} />
      <SecondaryButton title="Discard" disabled={busy} onPress={onDiscard} />
    </View>
  )
}

export const styles = StyleSheet.create({
  shell: { overflow: 'hidden', borderLeftWidth: StyleSheet.hairlineWidth * 2, borderRightWidth: StyleSheet.hairlineWidth * 2 },
  first: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  last: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20, borderBottomWidth: StyleSheet.hairlineWidth * 2 },
  hairline: DIVIDER,
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  bleed: { marginHorizontal: -16 },
  filter: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  pending: { gap: 10 },
})
