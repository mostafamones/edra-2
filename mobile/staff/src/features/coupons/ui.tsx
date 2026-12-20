import { DIVIDER } from '../../design/divider.ts'
import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Notice, SecondaryButton, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { PendingCommand } from './models.ts'

export type CouponsPlatform = Pick<SessionsPlatform, 'Header' | 'Sheet' | 'Menu' | 'present' | 'useBottomInset'>

/**
 * One row of a grouped list (the Students directory shell): rounded first and last rows, hairlines between.
 * `trailing` (a row menu, as Teaching's entry rows) sits beside the row's content and stays its own control.
 */
export function GroupedRow({ first, last, children, onPress, label, disabled, trailing }: {
  first: boolean; last: boolean; children: ReactNode; onPress?: () => void; label: string; disabled?: boolean; trailing?: ReactNode
}) {
  const theme = useTheme()
  const content = <View style={styles.row}>{children}</View>
  const body = onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [pressed && { backgroundColor: theme.fill }]}>{content}</Pressable>
  ) : <View accessible accessibilityLabel={label}>{content}</View>
  return (
    <View style={[styles.shell, { backgroundColor: theme.card, borderColor: theme.border }, first && styles.first, last && styles.last]}>
      {!first && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
      {trailing ? <View style={styles.split}><View style={styles.main}>{body}</View>{trailing}</View> : body}
    </View>
  )
}

/**
 * iOS runs a dialog's action while UIKit is still dismissing it (React Native shows alerts in their own window), so a
 * share sheet or alert presented at once can be dropped or attached to the closing window. Follow-ups run once the
 * dismissal has finished; they are cancelled with the screen, and callers re-check their data when they run.
 * Android dialogs close before their click handler runs, so nothing waits there.
 */
const DIALOG_DISMISS_MS = 450

export function useAfterDialog() {
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const timer of pending) clearTimeout(timer)
      pending.clear()
    }
  }, [])
  return useCallback((run: () => void) => {
    if (Platform.OS !== 'ios') return run()
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      run()
    }, DIALOG_DISMISS_MS)
    timers.current.add(timer)
  }, [])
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
  split: { flexDirection: 'row', alignItems: 'center' },
  main: { flex: 1, minWidth: 0 },
  menu: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  bleed: { marginHorizontal: -16 },
  filter: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  pending: { gap: 10 },
})
