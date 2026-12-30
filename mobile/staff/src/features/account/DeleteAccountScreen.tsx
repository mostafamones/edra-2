import { useState } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Notice, PrimaryButton, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { DELETE_CONFIRMATION, failureMessage, type AccountApi } from './api.ts'
import type { AccountModel } from './model.ts'

/**
 * Delete account, pushed from Settings: the same erasure as the web Security page. The exact phrase is checked again
 * by the server; owners are refused until they transfer their academies. Success ends every session, so the app
 * signs out.
 */
export function DeleteAccountScreen({ model, api, platform, onDeleted }: {
  model: AccountModel
  api: Pick<AccountApi, 'deleteAccount'>
  platform: SessionsPlatform
  onDeleted: () => void
}) {
  const theme = useTheme()
  const bottom = platform.useBottomInset()
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const matches = confirmation.trim().toLowerCase() === DELETE_CONFIRMATION

  const submit = async () => {
    if (!matches || busy) return
    setError(null)
    setBusy(true)
    const result = await api.deleteAccount(DELETE_CONFIRMATION)
    if (result.ok) return onDeleted()
    setBusy(false)
    if (model.handled(result.error)) setError(failureMessage(result.error))
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Delete account" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flex: 1 }}>
          <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
            <Text variant="body">
              This permanently erases your profile, photo, phone number and sign-in access, and signs you out everywhere. Academy records you worked on remain, shown as “Deleted user”.
            </Text>
            {!!error && <Notice icon="alert-02" tone="warning" title={error} />}
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text variant="label" color={theme.muted}>Type “{DELETE_CONFIRMATION}” to confirm</Text>
              <TextInput value={confirmation} onChangeText={(text) => { setConfirmation(text); setError(null) }} editable={!busy}
                autoCapitalize="none" autoCorrect={false} spellCheck={false} accessibilityLabel={`Type ${DELETE_CONFIRMATION} to confirm`}
                onSubmitEditing={() => void submit()} style={[type.field, styles.text, { color: theme.text }]} />
            </View>
            <PrimaryButton title={busy ? 'Deleting…' : 'Delete account'} destructive disabled={!matches || busy} onPress={() => void submit()} />
          </ScrollView>
          <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
        </View>
      </KeyboardAvoidingView>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 2 },
  text: { paddingVertical: 6, paddingHorizontal: 0, minHeight: 36 },
})
