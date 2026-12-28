import { useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { requireOptionalNativeModule } from 'expo-modules-core'
import { Notice, Text } from '../../design/components.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { Avatar } from '../home/Avatar.tsx'
import { failureMessage, type AccountApi, type AccountResult, type AvatarInfo } from './api.ts'
import { AvatarCropModal, type CropSource, type CroppedImage } from './AvatarCropModal.tsx'
import { normalizeName, profileNamesDirty, type AccountModel } from './model.ts'
import { useEditorGuard } from '../../design/useEditorGuard.ts'

const NAME_MAX = 200
/** The server's limit for a picture upload. */
const UPLOAD_MAX = 900_000

const normalize = normalizeName

/**
 * Edit profile, pushed from Settings: the picture (choose, crop, remove) and the full and display names. The route is
 * guarded: Back (and Android Back) leaves at once when the names are saved, else asks Discard / Keep editing.
 */
export function EditProfileScreen({ model, api, platform, onClose }: {
  model: AccountModel; api: Pick<AccountApi, 'updateNames' | 'uploadAvatar' | 'removeAvatar'>; platform: SessionsPlatform; onClose: () => void
}) {
  const theme = useTheme()
  useModel(model)
  const account = model.account
  const bottom = platform.useBottomInset()

  const [fullName, setFullName] = useState(account?.fullName ?? '')
  const [displayName, setDisplayName] = useState(account?.displayName ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<{ fullName?: string; displayName?: string }>({})
  const [saved, setSaved] = useState(false)
  const [cropSource, setCropSource] = useState<CropSource | null>(null)
  const [uploading, setUploading] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const dirty = profileNamesDirty(account, fullName, displayName)
  const back = useEditorGuard({ dirty, busy: saving || uploading, onLeave: onClose, present: platform.present })
  const leading = { title: 'Back', icon: 'chevron-left', disabled: saving || uploading, onPress: back }

  if (!account) return <platform.Header title="Edit profile" leading={leading} />

  const full = normalize(fullName)
  const display = normalize(displayName) || null
  const hasPicture = !!(account.avatarVersion || account.avatarUrl)

  const save = async () => {
    setError(null)
    setSaved(false)
    if (!full) return setFieldErrors({ fullName: 'Enter your full name.' })
    if (full.length > NAME_MAX || (display && display.length > NAME_MAX)) {
      return setFieldErrors(full.length > NAME_MAX ? { fullName: `Use at most ${NAME_MAX} characters.` } : { displayName: `Use at most ${NAME_MAX} characters.` })
    }
    setFieldErrors({})
    setSaving(true)
    const result = await api.updateNames({ fullName: full, displayName: display })
    setSaving(false)
    if (!result.ok) {
      if (!model.handled(result.error)) return
      setFieldErrors(result.error.fieldErrors ?? {})
      return setError(failureMessage(result.error))
    }
    model.applyNames(result.value)
    setFullName(result.value.fullName)
    setDisplayName(result.value.displayName ?? '')
    setSaved(true)
  }

  /** Applies a picture change, or its refusal (a version conflict also brings the server's current picture). */
  const settle = (result: AccountResult<AvatarInfo>): boolean => {
    setUploading(false)
    if (result.ok) {
      model.applyAvatar(result.value)
      return true
    }
    if (!model.handled(result.error)) return false
    if (result.error.currentAvatar) model.applyAvatar(result.error.currentAvatar)
    setPhotoError(failureMessage(result.error))
    return false
  }

  const upload = async (image: CroppedImage) => {
    setUploading(true)
    setPhotoError(null)
    if (settle(await api.uploadAvatar(image, account.avatarVersion))) setCropSource(null)
  }

  const choose = async (afterSheet = false) => {
    setPhotoError(null)
    // The action sheet must finish closing before the system picker can present.
    if (afterSheet && Platform.OS === 'ios') await new Promise((resolve) => setTimeout(resolve, 350))
    const picker = require('expo-image-picker') as typeof import('expo-image-picker')
    // A build without the image manipulator crops in the system picker instead (a smaller, square JPEG).
    const canCrop = !!requireOptionalNativeModule('ExpoImageManipulator')
    try {
      const result = await picker.launchImageLibraryAsync(canCrop
        ? { mediaTypes: ['images'], quality: 1, exif: false }
        : { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.5, exif: false })
      const asset = result.canceled ? null : result.assets[0]
      if (!asset) return
      if (!asset.width || !asset.height || asset.width < 64 || asset.height < 64) return setPhotoError('Choose a photo at least 64 × 64 pixels.')
      if (canCrop) return setCropSource({ uri: asset.uri, width: asset.width, height: asset.height })
      if ((asset.fileSize ?? 0) > UPLOAD_MAX) return setPhotoError('This photo is too large. Choose a smaller one.')
      await upload({ uri: asset.uri, mime: asset.mimeType === 'image/png' ? 'image/png' : 'image/jpeg' })
    } catch {
      setPhotoError("Couldn't open your photos. Try again.")
    }
  }

  const remove = () => platform.present({
    style: 'alert',
    title: 'Remove your picture?',
    actions: [
      { title: 'Remove', role: 'destructive', onPress: () => {
        setUploading(true)
        setPhotoError(null)
        void api.removeAvatar(account.avatarVersion).then(settle)
      } },
      { title: 'Cancel', role: 'cancel' },
    ],
  })

  const pictureActions = () => hasPicture
    ? platform.present({
      style: 'actionSheet',
      title: 'Profile picture',
      actions: [
        { title: 'Choose photo', onPress: () => void choose(true) },
        { title: 'Remove picture', role: 'destructive', onPress: remove },
        { title: 'Cancel', role: 'cancel' },
      ],
    })
    : void choose()

  const busy = saving || uploading
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Edit profile" leading={leading}
        trailing={saving ? { title: 'Saving', busy: true, onPress: () => {} } : { title: 'Save', role: 'confirm', disabled: !dirty || busy, onPress: () => void save() }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
          <View style={styles.picture}>
            <Pressable accessibilityRole="button" accessibilityLabel={hasPicture ? 'Change picture' : 'Add picture'} disabled={busy} onPress={pictureActions}
              style={({ pressed }) => [{ opacity: uploading ? 0.5 : pressed ? 0.75 : 1 }]}>
              <Avatar uri={account.avatarUrl} size={96} />
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={pictureActions} hitSlop={8} style={({ pressed }) => pressed && { opacity: 0.6 }}>
              <Text variant="button" color={busy ? theme.muted : theme.accentText}>{uploading ? 'Saving…' : hasPicture ? 'Change picture' : 'Add picture'}</Text>
            </Pressable>
          </View>

          {!!photoError && !cropSource && <Notice icon="alert-02" tone="warning" title={photoError} />}
          {!!error && <Notice icon="alert-02" tone="warning" title={error} />}
          {saved && !dirty && <Notice icon="tick-02" tone="success" title="Profile saved" />}

          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Field label="Full name" value={fullName} error={fieldErrors.fullName} editable={!saving} textContentType="name"
              onChange={(text) => { setFullName(text); setFieldErrors((e) => ({ ...e, fullName: undefined })); setSaved(false) }} />
            <View style={[DIVIDER, { backgroundColor: theme.border }]} />
            <Field label="Display name" value={displayName} error={fieldErrors.displayName} editable={!saving} placeholder="Optional" textContentType="nickname"
              onChange={(text) => { setDisplayName(text); setFieldErrors((e) => ({ ...e, displayName: undefined })); setSaved(false) }} />
          </View>
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
        </View>
      </KeyboardAvoidingView>

      <AvatarCropModal source={cropSource} busy={uploading} error={photoError}
        onCancel={() => { setCropSource(null); setPhotoError(null) }} onConfirm={(image) => void upload(image)} />
    </View>
  )
}

function Field({ label, value, error, onChange, ...props }: {
  label: string; value: string; error?: string; onChange: (text: string) => void
  editable?: boolean; placeholder?: string; textContentType?: 'name' | 'nickname'
}) {
  const theme = useTheme()
  return (
    <View style={styles.input}>
      <Text variant="label" color={error ? theme.danger : theme.muted}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} accessibilityLabel={error ? `${label}, ${error}` : label} maxLength={NAME_MAX} autoCapitalize="words"
        style={[type.field, styles.text, { color: theme.text }]} placeholderTextColor={theme.muted} {...props} />
      {!!error && <Text variant="small" color={theme.danger} accessibilityLiveRegion="polite">{error}</Text>}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  picture: { alignItems: 'center', gap: 10, paddingVertical: 8 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  input: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 2 },
  text: { paddingVertical: 6, paddingHorizontal: 0, minHeight: 36 },
})
