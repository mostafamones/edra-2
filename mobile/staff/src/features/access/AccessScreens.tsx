// Android screen bodies: React Native views that follow the iOS layout and copy with the shared semantic theme.
import { useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Bone, InlineBone } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { webTokens } from '../../design/tokens.generated.ts'
import { LaunchScreen } from '../../design/LaunchScreen.tsx'
import { NETWORK_MESSAGE } from './auth.ts'
import { SETUP_INSTRUCTION, type AccessScreenProps } from './platformTypes.ts'

function useAccessPalette() {
  const theme = useTheme()
  return {
    background: theme.canvas,
    label: theme.text,
    secondaryLabel: theme.muted,
    fill: theme.fill,
    accent: theme.dark ? webTokens.dark.primary : webTokens.light.primary,
    spinner: theme.accentText,
    onAccent: theme.onAccent,
    error: theme.danger,
    card: theme.card,
    border: theme.border,
  }
}

export function SignInScreen({ auth }: AccessScreenProps['SignIn']) {
  const palette = useAccessPalette()
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null)
  const signingIn = auth.state === 'signingIn'

  const submit = () => {
    if (signingIn) return
    passwordField.current?.blur()
    void auth.signIn(phone, password)
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <Text style={[styles.title, { color: palette.secondaryLabel }]} accessibilityRole="header">
          Sign in
        </Text>

        <View style={styles.field}>
          <Text style={[styles.label, { color: palette.label }]}>Phone number</Text>
          <TextInput
            value={phone}
            onChangeText={setPhone}
            placeholder="01012345678"
            placeholderTextColor={palette.secondaryLabel}
            accessibilityLabel="Phone number"
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordField.current?.focus()}
            editable={!signingIn}
            style={[styles.input, { backgroundColor: palette.fill, color: palette.label }]}
          />
          {auth.phoneError ? (
            <Text style={[styles.error, { color: palette.error }]} accessibilityLiveRegion="polite">
              {auth.phoneError}
            </Text>
          ) : null}
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { color: palette.label }]}>Password</Text>
          <TextInput
            ref={passwordField}
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            placeholderTextColor={palette.secondaryLabel}
            accessibilityLabel="Password"
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={submit}
            editable={!signingIn}
            style={[styles.input, { backgroundColor: palette.fill, color: palette.label }]}
          />
        </View>

        {auth.errorMessage ? (
          <Text style={[styles.error, { color: palette.error }]} accessibilityLabel={`Error: ${auth.errorMessage}`} accessibilityLiveRegion="polite">
            {auth.errorMessage}
          </Text>
        ) : null}

        <Pressable
          onPress={submit}
          disabled={signingIn}
          accessibilityRole="button"
          accessibilityLabel="Sign in"
          accessibilityState={{ disabled: signingIn, busy: signingIn }}
          android_ripple={{ color: '#ffffff33' }}
          style={[styles.button, { backgroundColor: palette.accent }]}
        >
          {signingIn ? (
            <View accessible accessibilityLabel="Signing in">
              <Bone style={{ width: 56, height: 14, borderRadius: 7, backgroundColor: palette.onAccent }} />
            </View>
          ) : <Text style={[styles.buttonText, { color: palette.onAccent }]}>Sign in</Text>}
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  )
}

function Progress({ label }: { label: string }) {
  const palette = useAccessPalette()
  return (
    <SafeAreaView style={[styles.screen, styles.center, { backgroundColor: palette.background }]}>
      <InlineBone width={44} height={44} radius={22} label={label} />
      <Text style={[styles.progressLabel, { color: palette.secondaryLabel }]}>{label}</Text>
    </SafeAreaView>
  )
}

export const RestoringScreen = () => <LaunchScreen />
export const SigningOutScreen = () => <Progress label="Signing out…" />

export function RestoreFailedScreen({ onRetry }: AccessScreenProps['RestoreFailed']) {
  const palette = useAccessPalette()
  return (
    <SafeAreaView style={[styles.screen, styles.center, { backgroundColor: palette.background }]}>
      <Text style={[styles.unavailableTitle, { color: palette.label }]} accessibilityRole="header">
        Couldn't sign you in
      </Text>
      <Text style={[styles.unavailableMessage, { color: palette.secondaryLabel }]}>{NETWORK_MESSAGE}</Text>
      <Pressable onPress={onRetry} accessibilityRole="button" style={[styles.button, styles.retry, { backgroundColor: palette.accent }]}>
        <Text style={[styles.buttonText, { color: palette.onAccent }]}>Retry</Text>
      </Pressable>
    </SafeAreaView>
  )
}

export function NotConfiguredScreen({ issues }: AccessScreenProps['NotConfigured']) {
  const palette = useAccessPalette()
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.list}>
        <Text style={[styles.navTitle, { color: palette.label }]} accessibilityRole="header">
          Setup needed
        </Text>
        <Text style={[styles.sectionHeader, { color: palette.secondaryLabel }]}>App is not configured</Text>
        <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Text style={[styles.row, { color: palette.label }]}>{SETUP_INSTRUCTION}</Text>
        </View>
        <Text style={[styles.sectionHeader, { color: palette.secondaryLabel }]}>Problems</Text>
        <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          {issues.map((issue) => (
            <Text key={issue} style={[styles.row, { color: palette.label }]}>
              {issue}
            </Text>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  form: { padding: 24, gap: 20 },
  title: { fontSize: 34, fontWeight: '700' },
  field: { gap: 6 },
  label: { fontSize: 15, fontWeight: '500' },
  input: { padding: 12, borderRadius: 10, fontSize: 17 },
  error: { fontSize: 13 },
  button: {
    minHeight: 48, borderRadius: 24,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, overflow: 'hidden',
  },
  buttonText: { fontSize: 17, fontWeight: '600' },
  progressLabel: { marginTop: 12, fontSize: 15 },
  unavailableTitle: { fontSize: 22, fontWeight: '700', textAlign: 'center' },
  unavailableMessage: { marginTop: 8, fontSize: 15, textAlign: 'center' },
  retry: { marginTop: 20 },
  list: { padding: 16, gap: 8 },
  navTitle: { fontSize: 28, fontWeight: '700', marginBottom: 8 },
  sectionHeader: { marginTop: 16, marginHorizontal: 16, fontSize: 13, textTransform: 'uppercase' },
  card: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  row: { paddingHorizontal: 16, paddingVertical: 12, fontSize: 17 },
})
