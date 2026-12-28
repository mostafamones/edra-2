import { DIVIDER } from '../../design/divider.ts'
import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Notice, SecondaryButton, Text } from '../../design/components.tsx'
import { FilterChip } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { useTheme } from '../../design/theme.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { CouponColor, CouponType } from './contract.ts'
import type { PendingCommand } from './models.ts'
import { ticketState } from './present.ts'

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

/** Horizontal filter capsules using the shared FilterChip. */
export function FilterPills<K extends string>({ items, value, onChange }: { items: readonly { key: K; title: string }[]; value: K; onChange: (key: K) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={styles.bleed}>
      {items.map((f) => (
        <FilterChip key={f.key} label={f.title} selected={value === f.key} onPress={() => onChange(f.key)} />
      ))}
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

/** The coupon palette per appearance (tone for text and glyphs, tint for the ticket); green is the Edra accent. */
const PALETTE: Record<Exclude<CouponColor, 'green'>, { light: [string, string]; dark: [string, string] }> = {
  lilac: { light: ['#6D4FC2', '#EFEAFC'], dark: ['#B4A0FF', '#221A3A'] },
  blue: { light: ['#1D5FD1', '#E6EEFC'], dark: ['#8DB4FF', '#14213A'] },
  amber: { light: ['#9A5B00', '#FBF0DC'], dark: ['#FDB863', '#33240D'] },
  rose: { light: ['#C0305A', '#FCE7EE'], dark: ['#FF8FB0', '#3A1622'] },
  teal: { light: ['#0F7A73', '#DDF3F1'], dark: ['#6FD8CF', '#0F2E2B'] },
}

/** A type's color: its chosen one, or green and lilac alternating in list order (the web does the same). */
export const resolveColor = (color: CouponColor | null | undefined, index: number): CouponColor => color ?? (index % 2 === 0 ? 'green' : 'lilac')

export function useTicketTone(color: CouponColor) {
  const theme = useTheme()
  if (color === 'green') return { tone: theme.accentText, tint: theme.soft }
  const [tone, tint] = PALETTE[color][theme.dark ? 'dark' : 'light']
  return { tone, tint }
}

/** One palette swatch: the tone as a filled circle, ringed when chosen. */
export function Swatch({ color, selected, onPress, disabled }: { color: CouponColor; selected: boolean; onPress: () => void; disabled?: boolean }) {
  const theme = useTheme()
  const { tone } = useTicketTone(color)
  return (
    <Pressable accessibilityRole="radio" accessibilityLabel={color[0]!.toUpperCase() + color.slice(1)} accessibilityState={{ selected, disabled: !!disabled }}
      disabled={disabled} onPress={onPress} hitSlop={4} style={[styles.swatch, { borderColor: selected ? tone : 'transparent' }]}>
      <View style={[styles.swatchFill, { backgroundColor: tone }]}>{selected && <FeatureIcon name="tick-02" size={14} color={theme.dark ? '#000000' : '#FFFFFF'} />}</View>
    </Pressable>
  )
}

/** The ticket glyph in a tinted well, beside a batch or a type. */
export function TypeTag({ color, size = 40 }: { color: CouponColor; size?: number }) {
  const { tone, tint } = useTicketTone(color)
  return (
    <View style={[styles.tag, { width: size, height: size, borderRadius: size * 0.34, backgroundColor: tint }]}>
      <FeatureIcon name="ticket-01" size={Math.round(size * 0.52)} color={tone} />
    </View>
  )
}

const NOTCH = 7
const DASHES = Array.from({ length: 40 }, (_, i) => i)

/**
 * One coupon type as a ticket. The upper half copies the next code of the shared rotation; the stub, below the
 * perforation, generates a batch of the type. `flashing` shows the Copied confirmation for a moment.
 */
export function Ticket({ type, color, width, flashing, busy, onCopy, onGenerate }: {
  type: CouponType; color: CouponColor; width: number; flashing: boolean; busy: boolean; onCopy: () => void; onGenerate?: () => void
}) {
  const theme = useTheme()
  const { tone, tint } = useTicketTone(color)
  const state = ticketState(type, flashing)
  const copyLabel = `${type.name}, ${type.available} of ${type.unused} left, ${state.hint}`
  return (
    <View style={[styles.ticket, { width, backgroundColor: tint }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={copyLabel} accessibilityState={{ disabled: state.disabled || busy }}
        disabled={state.disabled || busy} onPress={onCopy} style={({ pressed }) => [styles.ticketTop, pressed && styles.pressed]}>
        <View style={styles.ticketLine}>
          <Text variant="callout" color={tone} numberOfLines={1} style={styles.flex}>{type.name}</Text>
          <FeatureIcon name={state.icon} size={19} color={tone} />
        </View>
        <View style={styles.amount}>
          <Text variant="number" style={styles.count}>{type.available}</Text>
          <Text variant="caption" color={theme.muted} numberOfLines={1}> of {type.unused} left</Text>
        </View>
        <Text variant="caption" color={state.disabled ? theme.muted : tone}>{state.hint}</Text>
      </Pressable>
      <View style={styles.perforation}>
        <View style={styles.dashes}>{DASHES.map((i) => <View key={i} style={[styles.dash, { backgroundColor: tone }]} />)}</View>
        <View style={[styles.notch, styles.notchLeft, { backgroundColor: theme.canvas }]} />
        <View style={[styles.notch, styles.notchRight, { backgroundColor: theme.canvas }]} />
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Generate ${type.name} coupons`} accessibilityState={{ disabled: !onGenerate }}
        disabled={!onGenerate} onPress={onGenerate} style={({ pressed }) => [styles.stub, pressed && styles.pressed]}>
        <Text variant="callout" color={tone} style={styles.prefix}>{type.prefix}</Text>
        <FeatureIcon name="add-01" size={17} color={tone} />
      </Pressable>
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
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 2 },
  bleed: { marginHorizontal: -16 },
  pending: { gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  tag: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, padding: 2 },
  swatchFill: { flex: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  ticket: { borderRadius: 20, overflow: 'hidden' },
  ticketTop: { paddingHorizontal: 12, paddingTop: 13, paddingBottom: 11 },
  ticketLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  amount: { flexDirection: 'row', alignItems: 'baseline', marginTop: 8, marginBottom: 2 },
  count: { fontSize: 26, lineHeight: 32 },
  perforation: { height: NOTCH * 2, justifyContent: 'center' },
  dashes: { flexDirection: 'row', gap: 4, marginHorizontal: 12, overflow: 'hidden', opacity: 0.5 },
  dash: { width: 5, height: 1 },
  notch: { position: 'absolute', top: 0, width: NOTCH * 2, height: NOTCH * 2, borderRadius: NOTCH },
  notchLeft: { left: -NOTCH },
  notchRight: { right: -NOTCH },
  stub: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, minHeight: 44 },
  prefix: { fontVariant: ['tabular-nums'], letterSpacing: 1 },
})
