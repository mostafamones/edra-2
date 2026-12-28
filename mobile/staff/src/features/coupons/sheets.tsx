import { DIVIDER } from '../../design/divider.ts'
import { useState } from 'react'
import { KeyboardAvoidingView, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import { Group } from '../students/ui.tsx'
import { SectionTitle } from '../teaching/ui.tsx'
import { COUPON_COLORS, type CouponColor, type CouponType } from './contract.ts'
import type { CouponsModel, GeneratedBatch, Outcome } from './models.ts'
import { couponCount, normalizeName, normalizePrefix, parseQuantity, typeKey } from './present.ts'
import { FilterPills, PendingNotice, resolveColor, Swatch, TypeTag, type CouponsPlatform } from './ui.tsx'

const QUANTITIES = (['10', '24', '50', '100'] as const).map((key) => ({ key: key as `${number}`, title: key }))

/**
 * Generate coupons: a type (default first) and a number from 1 to 1000, confirmed before sending. While a generation is
 * unconfirmed the choices are locked and only Retry (the same request and key) or Discard are offered, so a batch is
 * never generated twice by accident.
 */
export function GenerateSheet({ model, platform, initialType, onClose, onGenerated }: {
  model: CouponsModel; platform: CouponsPlatform; initialType?: string; onClose: () => void; onGenerated: (batch: GeneratedBatch) => void
}) {
  const theme = useTheme()
  useModel(model)
  const types = model.types?.types ?? []
  const pending = model.pending?.kind === 'generate' ? model.pending : null
  // An unconfirmed generation keeps its own type and quantity.
  const pendingBody = pending?.body as { type_id: string | null; quantity: number } | undefined
  const [chosen, setChosen] = useState<string>(() => types.some((t) => typeKey(t) === initialType) ? initialType! : typeKey(types.find((t) => t.is_default) ?? types[0] ?? { id: null }))
  const [quantity, setQuantity] = useState(() => String(pendingBody?.quantity ?? 10))
  const [message, setMessage] = useState<string | null>(null)
  const selected = pendingBody ? types.find((t) => t.id === pendingBody.type_id) ?? null : types.find((t) => typeKey(t) === chosen) ?? null
  const count = pendingBody?.quantity ?? parseQuantity(quantity)
  const locked = model.busy || !!pending
  const otherPending = !!model.pending && !pending
  const ready = !!selected && !!count && !locked && !otherPending && !!model.types?.year

  const settle = (outcome: Outcome<GeneratedBatch> | null) => {
    if (!outcome) return
    if (outcome.ok) return onGenerated(outcome.value)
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
      <platform.Header title="New Batch" leading={{ title: 'Cancel', role: 'cancel', disabled: model.busy, onPress: onClose }}
        trailing={model.busy ? { title: 'Generating', busy: true, onPress: () => {} } : { title: 'Generate', role: 'confirm', disabled: !ready, onPress: confirm }} />
      <KeyboardAvoidingView style={styles.fill} behavior={RNPlatform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.fill}>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.content}>
          {pending && <PendingNotice pending={pending} busy={model.busy} onRetry={async () => settle(await model.retry() as Outcome<GeneratedBatch> | null)} onDiscard={() => model.discardPending()} />}
          {otherPending && <Notice icon="alert-02" tone="warning" title="Retry or discard the unconfirmed change first." />}
          {message && <Notice icon="alert-02" tone="warning" title={message} />}
          <SectionTitle gap={14} title="Coupon type" />
          {types.length ? (
            <Group>
              {types.map((t, i) => {
                const on = selected ? typeKey(selected) === typeKey(t) : false
                return (
                  <Pressable key={typeKey(t)} accessibilityRole="radio" accessibilityState={{ selected: on, disabled: locked }} accessibilityLabel={`${t.name}, ${t.prefix}`}
                    disabled={locked} onPress={() => setChosen(typeKey(t))} style={({ pressed }) => [styles.choice, pressed && { backgroundColor: theme.fill }]}>
                    <TypeTag color={resolveColor(t.color, i)} size={36} />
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
          <FilterPills items={QUANTITIES} value={(pendingBody ? String(pendingBody.quantity) : quantity) as `${number}`} onChange={(v) => !locked && setQuantity(v)} />
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
        </View>
      </KeyboardAvoidingView>
    </View>
  )
}

/** Managers' coupon types: tapping a type opens its edit form; New type opens the same form empty. */
export function TypesSheet({ model, platform, onEdit, onCreate, onClose }: {
  model: CouponsModel; platform: CouponsPlatform; onEdit: (type: CouponType) => void; onCreate: () => void; onClose: () => void
}) {
  const theme = useTheme()
  useModel(model)
  const types = model.types?.types ?? []
  const locked = model.busy || !!model.pending
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Coupon types" leading={{ title: 'Done', role: 'cancel', disabled: model.busy, onPress: onClose }}
        trailing={{ title: 'New type', icon: 'hugeicons-add-01', disabled: locked || !model.types?.year, onPress: onCreate }} />
      <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.content}>
        {model.pending && <PendingNotice pending={model.pending} busy={model.busy} onRetry={() => void model.retry()} onDiscard={() => model.discardPending()} />}
        {types.length ? (
          <Group>
            {types.map((t, i) => (
              <Pressable key={typeKey(t)} accessibilityRole="button" accessibilityLabel={`Edit ${t.name}, ${t.prefix}${t.is_default ? ', Default' : ''}`}
                disabled={locked} onPress={() => onEdit(t)} style={({ pressed }) => [styles.choice, pressed && { backgroundColor: theme.fill }]}>
                <TypeTag color={resolveColor(t.color, i)} size={36} />
                <View style={styles.flex}>
                  <Text variant="title" numberOfLines={1}>{t.name}</Text>
                  <Text variant="small" color={theme.muted}>{t.is_default ? `${t.prefix} · Default` : t.prefix}</Text>
                </View>
                <FeatureIcon name="pencil-edit-02" size={19} color={theme.muted} />
              </Pressable>
            ))}
          </Group>
        ) : <Notice icon="alert-02" title="No coupon types" />}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

export type TypeEdit = { mode: 'create'; color: CouponColor } | { mode: 'edit'; type: CouponType; color: CouponColor }

/**
 * One form for a new or existing type: the name, then the color and the prefix side by side. Saving sends one command
 * per changed field. Managers delete a custom type from here after confirming; the default stays.
 */
export function TypeSheet({ edit, model, platform, onDelete, onClose }: {
  edit: TypeEdit; model: CouponsModel; platform: CouponsPlatform; onDelete: (type: CouponType) => void; onClose: () => void
}) {
  const theme = useTheme()
  useModel(model)
  const current = edit.mode === 'edit' ? edit.type : null
  const [name, setName] = useState(current?.name ?? '')
  const [prefix, setPrefix] = useState(current?.prefix ?? '')
  const [color, setColor] = useState<CouponColor>(edit.color)
  const [message, setMessage] = useState<string | null>(null)
  const pending = model.pending && ['create', 'rename', 'prefix', 'color'].includes(model.pending.kind) ? model.pending : null
  const otherPending = !!model.pending && !pending
  const locked = model.busy || !!model.pending
  const validName = normalizeName(name)
  const validPrefix = normalizePrefix(prefix)
  // The not-yet-created Regular can't be renamed until it exists.
  const nameEditable = !current || !!current.id
  const changed = !current || validName !== current.name || validPrefix !== current.prefix || color !== edit.color
  const ready = !locked && changed && !!validName && !!validPrefix
  const canDelete = !!current?.id && !current.is_default

  const settle = (outcome: Outcome | null) => {
    if (!outcome) return
    if (outcome.ok) return onClose()
    setMessage(outcome.uncertain ? null : outcome.message)
  }
  const save = async () => {
    if (!ready) return
    setMessage(null)
    if (!current) return settle(await model.createType(validName!, validPrefix!, color))
    settle(await model.saveType({ ...current, color: edit.color }, { name: validName!, prefix: validPrefix!, color }))
  }
  const prefixError = prefix && !validPrefix ? 'Enter two to four letters.' : undefined

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={current ? 'Edit type' : 'New type'} leading={{ title: 'Cancel', role: 'cancel', disabled: model.busy, onPress: onClose }}
        trailing={model.busy ? { title: 'Saving', busy: true, onPress: () => {} } : { title: 'Save', role: 'confirm', disabled: !ready, onPress: () => void save() }} />
      <View style={styles.fill}>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.content}>
        {pending && <PendingNotice pending={pending} busy={model.busy} onRetry={async () => settle(await model.retry())} onDiscard={() => model.discardPending()} />}
        {otherPending && <Notice icon="alert-02" tone="warning" title="Retry or discard the unconfirmed change first." />}
        {message && <Notice icon="alert-02" tone="warning" title={message} />}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Input label="Name" value={name} onChange={setName} maxLength={80} editable={!locked && nameEditable} autoCapitalize="words" />
        </View>
        <View style={styles.pair}>
          <View style={[styles.card, styles.colors, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text variant="label" color={theme.muted}>Color</Text>
            <View accessibilityRole="radiogroup" style={styles.swatches}>
              {COUPON_COLORS.map((c) => <Swatch key={c} color={c} selected={c === color} disabled={locked} onPress={() => setColor(c)} />)}
            </View>
          </View>
          <View style={[styles.card, styles.prefix, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Input label="Prefix" value={prefix} onChange={(v) => setPrefix(v.toUpperCase().replace(/[^A-Z]/g, ''))} maxLength={4} editable={!locked}
              autoCapitalize="characters" error={prefixError} />
          </View>
        </View>
        {canDelete && (
          <Pressable accessibilityRole="button" disabled={locked} onPress={() => onDelete(current!)} style={({ pressed }) => [styles.delete, pressed && { opacity: 0.6 }]}>
            <Text variant="button" color={theme.danger}>Delete type</Text>
          </Pressable>
        )}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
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
  fill: { flex: 1 },
  content: { padding: 16, gap: 10, paddingBottom: 40 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  hairline: DIVIDER,
  field: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 2 },
  input: { paddingVertical: 6, paddingHorizontal: 0, minHeight: 36 },
  pair: { flexDirection: 'row', gap: 10 },
  colors: { flex: 1, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 10, gap: 8 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  prefix: { width: 112 },
  delete: { minHeight: 46, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
})
