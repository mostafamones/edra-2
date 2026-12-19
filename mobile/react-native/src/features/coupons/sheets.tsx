import { DIVIDER } from '../../design/divider.ts'
import { useState } from 'react'
import { KeyboardAvoidingView, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { useModel } from '../sessions/screens/hooks.ts'
import { Group } from '../students/ui.tsx'
import { SectionTitle } from '../teaching/ui.tsx'
import type { CouponType, GenerateReceipt } from './contract.ts'
import type { CouponsModel, Outcome } from './models.ts'
import { couponCount, normalizeName, normalizePrefix, parseQuantity, typeKey } from './present.ts'
import { PendingNotice, type CouponsPlatform } from './ui.tsx'

/**
 * Generate coupons: a type (default first) and a number from 1 to 1000, confirmed before sending. While a generation is
 * unconfirmed the choices are locked and only Retry (the same request and key) or Discard are offered, so a batch is
 * never generated twice by accident.
 */
export function GenerateSheet({ model, platform, onClose, onGenerated }: {
  model: CouponsModel; platform: CouponsPlatform; onClose: () => void; onGenerated: (receipt: GenerateReceipt, type: CouponType) => void
}) {
  const theme = useTheme()
  useModel(model)
  const types = model.types?.types ?? []
  const pending = model.pending?.kind === 'generate' ? model.pending : null
  // An unconfirmed generation keeps its own type and quantity.
  const pendingBody = pending?.body as { type_id: string | null; quantity: number } | undefined
  const [chosen, setChosen] = useState<string>(() => typeKey(types.find((t) => t.is_default) ?? types[0] ?? { id: null }))
  const [quantity, setQuantity] = useState(() => String(pendingBody?.quantity ?? 10))
  const [message, setMessage] = useState<string | null>(null)
  const selected = pendingBody ? types.find((t) => t.id === pendingBody.type_id) ?? null : types.find((t) => typeKey(t) === chosen) ?? null
  const count = pendingBody?.quantity ?? parseQuantity(quantity)
  const locked = model.busy || !!pending
  const otherPending = !!model.pending && !pending
  const ready = !!selected && !!count && !locked && !otherPending && !!model.types?.year

  const settle = (outcome: Outcome<GenerateReceipt> | null) => {
    if (!outcome) return
    if (outcome.ok) return selected && onGenerated(outcome.value, selected)
    setMessage(outcome.uncertain ? null : outcome.message)
  }
  const confirm = () => {
    if (!ready || !selected || !count) return
    setMessage(null)
    platform.present({
      style: 'alert',
      title: `Generate ${couponCount(count)}?`,
      message: `${selected.name} · ${selected.prefix}`,
      actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Generate', onPress: async () => settle(await model.generate(selected, count)) }],
    })
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Generate coupons" leading={{ title: 'Cancel', role: 'cancel', disabled: model.busy, onPress: onClose }}
        trailing={model.busy ? { title: 'Generating', busy: true, onPress: () => {} } : { title: 'Generate', role: 'confirm', disabled: !ready, onPress: confirm }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={RNPlatform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.content}>
          {pending && <PendingNotice pending={pending} busy={model.busy} onRetry={async () => settle(await model.retry() as Outcome<GenerateReceipt> | null)} onDiscard={() => model.discardPending()} />}
          {otherPending && <Notice icon="alert-02" tone="warning" title="Retry or discard the unconfirmed change first." />}
          {message && <Notice icon="alert-02" tone="warning" title={message} />}
          <SectionTitle gap={14} title="Coupon type" />
          {types.length ? (
            <Group>
              {types.map((t) => {
                const on = selected ? typeKey(selected) === typeKey(t) : false
                return (
                  <Pressable key={typeKey(t)} accessibilityRole="radio" accessibilityState={{ selected: on, disabled: locked }} accessibilityLabel={`${t.name}, ${t.prefix}`}
                    disabled={locked} onPress={() => setChosen(typeKey(t))} style={({ pressed }) => [styles.choice, pressed && { backgroundColor: theme.fill }]}>
                    <View style={styles.flex}>
                      <Text variant="title" numberOfLines={2}>{t.name}</Text>
                      <Text variant="small" color={theme.muted}>{t.prefix}</Text>
                    </View>
                    {on && <FeatureIcon name="tick-02" size={20} color={theme.accentText} />}
                  </Pressable>
                )
              })}
            </Group>
          ) : <Notice icon="alert-02" title="No coupon types" />}
          <SectionTitle gap={14} title="Number of coupons" />
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.field}>
              <TextInput value={pendingBody ? String(pendingBody.quantity) : quantity} onChangeText={(v) => setQuantity(v.replace(/\D/g, '').slice(0, 4))}
                editable={!locked} keyboardType="number-pad" maxLength={4} accessibilityLabel="Number of coupons"
                style={[type.field, styles.input, { color: theme.text }]} placeholderTextColor={theme.muted} />
            </View>
          </View>
          {!pendingBody && !count && <Text variant="small" color={theme.danger} accessibilityLiveRegion="polite">Enter 1 to 1000.</Text>}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  )
}

export type TypeEdit = { mode: 'create' } | { mode: 'rename'; type: CouponType } | { mode: 'prefix'; type: CouponType }

/** New type (name and prefix), Rename or Change prefix: one command per change, managers only. */
export function TypeSheet({ edit, model, platform, onClose }: { edit: TypeEdit; model: CouponsModel; platform: CouponsPlatform; onClose: () => void }) {
  const theme = useTheme()
  useModel(model)
  const current = edit.mode === 'create' ? null : edit.type
  const [name, setName] = useState(current?.name ?? '')
  const [prefix, setPrefix] = useState(current?.prefix ?? '')
  const [message, setMessage] = useState<string | null>(null)
  const kind = edit.mode
  const pending = model.pending?.kind === kind ? model.pending : null
  const otherPending = !!model.pending && !pending
  const validName = normalizeName(name)
  const validPrefix = normalizePrefix(prefix)
  const changed = edit.mode === 'rename' ? validName !== null && validName !== current?.name : edit.mode === 'prefix' ? validPrefix !== null && validPrefix !== current?.prefix : true
  const ready = !model.busy && !pending && !otherPending && changed && (edit.mode === 'prefix' || !!validName) && (edit.mode === 'rename' || !!validPrefix)
  const title = edit.mode === 'create' ? 'New type' : edit.mode === 'rename' ? 'Rename type' : 'Change prefix'

  const settle = (outcome: Outcome | null) => {
    if (!outcome) return
    if (outcome.ok) return onClose()
    setMessage(outcome.uncertain ? null : outcome.message)
  }
  const save = async () => {
    if (!ready) return
    setMessage(null)
    if (edit.mode === 'create') settle(await model.createType(validName!, validPrefix!))
    else if (edit.mode === 'rename') settle(await model.rename(edit.type, validName!))
    else settle(await model.changePrefix(edit.type, validPrefix!))
  }
  const prefixError = prefix && !validPrefix ? 'Enter two to four letters.' : undefined

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={title} leading={{ title: 'Cancel', role: 'cancel', disabled: model.busy, onPress: onClose }}
        trailing={model.busy ? { title: 'Saving', busy: true, onPress: () => {} } : { title: 'Save', role: 'confirm', disabled: !ready, onPress: () => void save() }} />
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.content}>
        {pending && <PendingNotice pending={pending} busy={model.busy} onRetry={async () => settle(await model.retry())} onDiscard={() => model.discardPending()} />}
        {otherPending && <Notice icon="alert-02" tone="warning" title="Retry or discard the unconfirmed change first." />}
        {message && <Notice icon="alert-02" tone="warning" title={message} />}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          {edit.mode !== 'prefix' && (
            <Input label="Name" value={name} onChange={setName} maxLength={80} editable={!model.busy && !pending} autoCapitalize="words" />
          )}
          {edit.mode === 'create' && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
          {edit.mode !== 'rename' && (
            <Input label="Prefix" value={prefix} onChange={(v) => setPrefix(v.toUpperCase().replace(/[^A-Z]/g, ''))} maxLength={4} editable={!model.busy && !pending}
              autoCapitalize="characters" error={prefixError} />
          )}
        </View>
      </ScrollView>
    </View>
  )
}

function Input({ label, value, onChange, error, ...props }: {
  label: string; value: string; onChange: (text: string) => void; error?: string; maxLength: number; editable: boolean; autoCapitalize: 'words' | 'characters'
}) {
  const theme = useTheme()
  return (
    <View style={styles.field}>
      <Text variant="label" color={error ? theme.danger : theme.muted}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} accessibilityLabel={error ? `${label}, ${error}` : label} autoCorrect={false}
        style={[type.field, styles.input, { color: theme.text }]} placeholderTextColor={theme.muted} {...props} />
      {!!error && <Text variant="small" color={theme.danger} accessibilityLiveRegion="polite">{error}</Text>}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10, paddingBottom: 40 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  hairline: DIVIDER,
  field: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 2 },
  input: { paddingVertical: 6, paddingHorizontal: 0, minHeight: 36 },
})
