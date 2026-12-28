import { useCallback, useEffect, useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Bone, BoneLine, Notice, PrimaryButton, SecondaryButton, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { normalizeEgyptianPhone } from '../access/phone.ts'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { displayPhone, endsContactOperation, failureMessage, type AccountApi, type AccountFailure, type ContactActionValue, type ContactOperation } from './api.ts'
import type { AccountModel } from './model.ts'

const CODE_LENGTH = 6

/** Seconds left until `retryAt`, ticking down to 0. */
export function useCooldown(retryAt: string | null, now: () => number = Date.now): number {
  const remaining = useCallback((iso: string | null) => {
    const ms = iso ? Date.parse(iso) - now() : 0
    return Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / 1000) : 0
  }, [now])
  const [seconds, setSeconds] = useState(() => remaining(retryAt))
  useEffect(() => {
    setSeconds(remaining(retryAt))
    if (!retryAt) return
    const timer = setInterval(() => {
      const next = remaining(retryAt)
      setSeconds(next)
      if (next === 0) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [retryAt, remaining])
  return seconds
}

/**
 * Phone number, pushed from Settings: the login phone, changed by verifying a code sent to the current number and
 * then one sent to the new number (the server's contact flow, `purpose: login_phone`). A pending change resumes here.
 */
export function PhoneScreen({ model, api, platform, onChanged }: {
  model: AccountModel
  api: Pick<AccountApi, 'contacts' | 'contactAction'>
  platform: SessionsPlatform
  /** The login phone changed: the session refreshes so sign-in uses the new number. */
  onChanged?: () => void
}) {
  const theme = useTheme()
  const bottom = platform.useBottomInset()
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [phone, setPhone] = useState<string | null>(model.account?.loginPhone ?? null)
  const [operation, setOperation] = useState<ContactOperation | null>(null)
  const [changing, setChanging] = useState(false)
  const [newPhone, setNewPhone] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const cooldown = useCooldown(operation?.retryAt ?? null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    const result = await api.contacts()
    setLoading(false)
    if (!result.ok) {
      if (model.handled(result.error)) setLoadError(failureMessage(result.error))
      return
    }
    setPhone(result.value.loginPhone)
    model.applyLoginPhone(result.value.loginPhone)
    setOperation(result.value.operations[0] ?? null)
  }, [api, model])

  useEffect(() => void load(), [load])

  /** A refusal: shows it, and starts over when the change has ended. */
  const refused = (failure: AccountFailure) => {
    if (!model.handled(failure)) return
    setError(failureMessage(failure))
    if (endsContactOperation(failure.reason)) {
      setOperation(null)
      setCode('')
      void load()
    }
  }

  const proceed = async (value: ContactActionValue) => {
    if (value.kind === 'completed') {
      setOperation(null)
      setChanging(false)
      setNewPhone('')
      setCode('')
      setNotice('Phone number changed')
      onChanged?.()
      return void load()
    }
    if (value.kind === 'canceled') {
      setOperation(null)
      setCode('')
      return
    }
    setOperation(value.operation)
    setCode('')
    if (value.sendError) setError("Couldn't send the code. Try again.")
  }

  const act = async (run: () => ReturnType<typeof api.contactAction>) => {
    setError(null)
    setNotice(null)
    setBusy(true)
    const result = await run()
    setBusy(false)
    if (!result.ok) return refused(result.error)
    await proceed(result.value)
  }

  const start = () => {
    const normalized = normalizeEgyptianPhone(newPhone)
    if (!normalized) return setError('Enter a valid Egyptian mobile number.')
    void act(() => api.contactAction({ action: 'start', phone: normalized }))
  }
  const verify = () => {
    if (!operation) return
    if (code.length !== CODE_LENGTH) return setError('Enter the 6-digit code.')
    void act(() => api.contactAction({ action: 'verify', operationId: operation.id, code }))
  }
  const resend = () => operation && void act(() => api.contactAction({ action: 'resend', operationId: operation.id }))
  const complete = () => operation && void act(() => api.contactAction({ action: 'complete', operationId: operation.id }))
  const cancel = () => {
    if (!operation) {
      setChanging(false)
      setNewPhone('')
      setError(null)
      return
    }
    const id = operation.id
    void act(() => api.contactAction({ action: 'cancel', operationId: id })).then(() => setChanging(false))
  }

  let flow = null
  if (operation?.stage === 'verified') {
    flow = (
      <>
        <Text variant="title">Save {displayPhone(operation.newPhone) ?? operation.newPhone} as your number?</Text>
        <PrimaryButton title={busy ? 'Saving…' : 'Save number'} disabled={busy} onPress={complete} />
        <SecondaryButton title="Cancel change" disabled={busy} onPress={cancel} />
      </>
    )
  } else if (operation) {
    flow = (
      <>
        <View style={styles.step}>
          <Text variant="label" color={theme.muted}>{operation.stage === 'old' ? 'Step 1 of 2 · Current number' : 'Step 2 of 2 · New number'}</Text>
          <Text variant="title">Code sent to ••••{operation.recipientLast4}</Text>
        </View>
        <TextInput value={code} onChangeText={(text) => { setCode(text.replace(/\D/g, '').slice(0, CODE_LENGTH)); setError(null) }}
          editable={!busy} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" maxLength={CODE_LENGTH}
          accessibilityLabel="Verification code" placeholder="000000" placeholderTextColor={theme.muted} onSubmitEditing={verify}
          style={[type.number, styles.code, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]} />
        <PrimaryButton title={busy ? 'Verifying…' : 'Verify'} disabled={busy || code.length !== CODE_LENGTH} onPress={verify} />
        <SecondaryButton title={cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'} disabled={busy || cooldown > 0} onPress={resend} />
        <Pressable accessibilityRole="button" disabled={busy} onPress={cancel} style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }]}>
          <Text variant="button" color={theme.danger}>Cancel change</Text>
        </Pressable>
      </>
    )
  } else if (changing) {
    flow = (
      <>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text variant="label" color={theme.muted}>New mobile number</Text>
          <TextInput value={newPhone} onChangeText={(text) => { setNewPhone(text); setError(null) }} editable={!busy} autoFocus
            keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel" placeholder="01XXXXXXXXX" placeholderTextColor={theme.muted}
            accessibilityLabel="New mobile number" onSubmitEditing={start} style={[type.field, styles.text, { color: theme.text }]} />
        </View>
        <PrimaryButton title={busy ? 'Sending code…' : 'Continue'} disabled={busy || !newPhone.trim()} onPress={start} />
        <SecondaryButton title="Cancel" disabled={busy} onPress={cancel} />
      </>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Phone number" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
          {!!notice && <Notice icon="tick-02" tone="success" title={notice} />}
          {!!error && <Notice icon="alert-02" tone="warning" title={error} />}
          {loading && !loadError && phone === null ? <PhoneCardSkeleton /> : loadError ? (
            <Notice icon="cloud-off" title="Couldn't load your number" detail={loadError} action="Retry" onAction={() => void load()} />
          ) : (
            <>
              <View style={[styles.card, styles.current, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <View style={styles.flex}>
                  <Text variant="label" color={theme.muted}>Login phone</Text>
                  <Text variant="section" style={styles.digits}>{displayPhone(phone) ?? 'Not set'}</Text>
                </View>
                {!operation && !changing && (
                  <Pressable accessibilityRole="button" accessibilityLabel="Change phone number" onPress={() => { setNotice(null); setChanging(true) }} hitSlop={8}
                    style={({ pressed }) => pressed && { opacity: 0.6 }}>
                    <Text variant="button" color={theme.accentText}>Change</Text>
                  </Pressable>
                )}
              </View>
              {flow}
            </>
          )}
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
        </View>
      </KeyboardAvoidingView>
    </View>
  )
}

/** Matches the Login phone card: label + digits on the left, Change action on the right. */
function PhoneCardSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading phone number" style={[styles.card, styles.current, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <View style={styles.flex}>
        <BoneLine height={18} size={11} width={78} />
        <BoneLine height={28} size={19} width={156} />
      </View>
      <Bone style={styles.skeletonChange} />
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 2 },
  current: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  skeletonChange: { width: 58, height: 16, borderRadius: 8 },
  flex: { flex: 1, gap: 2 },
  digits: { fontVariant: ['tabular-nums'] },
  text: { paddingVertical: 6, paddingHorizontal: 0, minHeight: 36 },
  step: { gap: 4, marginTop: 6 },
  code: { textAlign: 'center', letterSpacing: 8, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth * 2, paddingVertical: 12 },
  link: { alignSelf: 'center', paddingVertical: 10 },
})
