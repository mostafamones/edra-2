import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { Linking, Platform, StyleSheet, View } from "react-native";

import { failureMessage, type AccountService } from "../../api/account.ts";
import type { AccountScope } from "../../core/scope.ts";
import { Button, InlineFeedback, ListRow, SPACING, Sheet, SheetRows, Text, TextField, useTheme } from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { AccountFrame, AccountHeader } from "./AccountHeader.tsx";
import { AccountRow } from "./AccountRow.tsx";
import { AvatarCropModal, type CropSource, type CroppedResult } from "./AvatarCropModal.tsx";
import { AvatarView } from "./AvatarView.tsx";
import type { ProfileModel } from "./profileModel.ts";

const NAME_MAX = 200;

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
}

export function EditProfileScreen({
  model,
  service,
  scope,
  onBack,
  onPickPreviewPhoto,
}: {
  model: ProfileModel;
  service: AccountService;
  scope: AccountScope;
  onBack: () => void;
  /** Optional hook for dev previews when a simulator has no camera/photos. */
  onPickPreviewPhoto?: () => CropSource;
}) {
  const state = useModel(model);
  const { colors } = useTheme();
  const account = state.account;

  const [fullName, setFullName] = useState(account?.fullName ?? "");
  const [displayName, setDisplayName] = useState(account?.displayName ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fullNameError, setFullNameError] = useState<string | undefined>(undefined);
  const [displayNameError, setDisplayNameError] = useState<string | undefined>(undefined);
  const [savedNotice, setSavedNotice] = useState(false);

  const [photoSheet, setPhotoSheet] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [cropSource, setCropSource] = useState<CropSource | null>(null);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoNeedsSettings, setPhotoNeedsSettings] = useState(false);

  if (!account) return null;

  const normFull = normalizeName(fullName);
  const normDisplay = normalizeName(displayName) || null;
  const dirty = normFull !== (account.fullName ?? "") || normDisplay !== (account.displayName ?? null);

  const handleSave = async () => {
    setError(null);
    setFullNameError(undefined);
    setDisplayNameError(undefined);
    setSavedNotice(false);

    if (!normFull) {
      setFullNameError("Full name is required.");
      return;
    }
    if (normFull.length > NAME_MAX) {
      setFullNameError(`Use at most ${NAME_MAX} characters.`);
      return;
    }
    if (normDisplay && normDisplay.length > NAME_MAX) {
      setDisplayNameError(`Use at most ${NAME_MAX} characters.`);
      return;
    }

    setSaving(true);
    const res = await service.updateNames({ fullName: normFull, displayName: normDisplay }, { scope });
    if (!scope.isActive) return;
    setSaving(false);

    if (!res.ok) {
      if (res.error.kind === "cancelled" || res.error.kind === "unauthenticated") return;
      setFullNameError(res.error.fieldErrors?.fullName);
      setDisplayNameError(res.error.fieldErrors?.displayName);
      setError(failureMessage(res.error));
      return;
    }
    model.applyNames(res.value);
    setFullName(res.value.fullName);
    setDisplayName(res.value.displayName ?? "");
    setSavedNotice(true);
  };

  const launchPicker = async (source: "camera" | "library") => {
    setPhotoSheet(false);
    setPhotoError(null);
    setPhotoNeedsSettings(false);
    if (onPickPreviewPhoto) {
      setCropSource(onPickPreviewPhoto());
      return;
    }
    if (Platform.OS === "ios") {
      // Wait for the photo options Sheet modal to finish dismissing before presenting UIKit's picker.
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    try {
      if (source === "camera") {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setPhotoNeedsSettings(!perm.canAskAgain);
          setPhotoError("Camera access is turned off. Enable it in Settings to take a photo.");
          return;
        }
      } else if (Platform.OS !== "ios") {
        // iOS uses PHPicker (no Photos permission needed); on Android, request permission when needed.
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setPhotoNeedsSettings(!perm.canAskAgain);
          setPhotoError("Photo library access is turned off. Enable it in Settings to choose a photo.");
          return;
        }
      }
      const picked =
        source === "camera"
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      if (!asset.width || !asset.height || asset.width < 64 || asset.height < 64) {
        setPhotoError("Choose a photo that is at least 64×64 pixels.");
        return;
      }
      setCropSource({ uri: asset.uri, width: asset.width, height: asset.height });
    } catch {
      setPhotoError("Couldn’t open the photo picker. Try again.");
    }
  };

  const handleConfirmCrop = async (cropped: CroppedResult) => {
    setUploading(true);
    setPhotoError(null);
    const res = await service.uploadAvatar(
      { uri: cropped.uri, mime: cropped.mime, expected: account.avatarVersion },
      { scope },
    );
    if (!scope.isActive) return;
    setUploading(false);
    if (!res.ok) {
      if (res.error.kind === "cancelled" || res.error.kind === "unauthenticated") return;
      if (res.error.currentAvatar) model.applyAvatar(res.error.currentAvatar);
      setPhotoError(failureMessage(res.error));
      return;
    }
    model.applyAvatar(res.value);
    setCropSource(null);
  };

  const handleRemovePhoto = async () => {
    setConfirmRemove(false);
    setUploading(true);
    setPhotoError(null);
    const res = await service.removeAvatar(account.avatarVersion, { scope });
    if (!scope.isActive) return;
    setUploading(false);
    if (!res.ok) {
      if (res.error.kind === "cancelled" || res.error.kind === "unauthenticated") return;
      if (res.error.currentAvatar) model.applyAvatar(res.error.currentAvatar);
      setPhotoError(failureMessage(res.error));
      return;
    }
    model.applyAvatar(res.value);
  };

  const hasAvatar = Boolean(account.avatarVersion || account.avatarUrl);

  return (
    <AccountFrame>
      <AccountHeader title="Edit profile" onBack={onBack} backLabel="Back to Profile" />

      <View style={styles.avatarBlock}>
        <AvatarView name={account.name ?? account.fullName} avatarUrl={account.avatarUrl} size={96} />
        <Button
          label={hasAvatar ? "Change photo" : "Add photo"}
          variant="secondary"
          size="sm"
          disabled={uploading || saving}
          onPress={() => setPhotoSheet(true)}
          style={styles.photoButton}
        />
      </View>

      {photoError ? (
        <InlineFeedback
          tone="danger"
          title={photoError}
          actionLabel={photoNeedsSettings ? "Open Settings" : undefined}
          onAction={photoNeedsSettings ? () => void Linking.openSettings() : undefined}
        />
      ) : null}
      {error ? <InlineFeedback tone="danger" title={error} /> : null}
      {savedNotice ? <InlineFeedback tone="success" title="Profile saved." /> : null}

      <View style={styles.form}>
        <TextField
          label="Full name"
          value={fullName}
          onChangeText={(text) => {
            setFullName(text);
            setFullNameError(undefined);
            setSavedNotice(false);
          }}
          error={fullNameError}
          autoCapitalize="words"
          maxLength={NAME_MAX}
          editable={!saving}
        />
        <TextField
          label="Display name"
          value={displayName}
          onChangeText={(text) => {
            setDisplayName(text);
            setDisplayNameError(undefined);
            setSavedNotice(false);
          }}
          error={displayNameError}
          placeholder="Optional"
          autoCapitalize="words"
          maxLength={NAME_MAX}
          editable={!saving}
        />
      </View>

      {account.levelLabel ? (
        <View style={[styles.levelCard, { borderColor: colors.border }]}>
          <Text variant="label" tone="muted">
            School level
          </Text>
          <Text variant="bodyStrong">{account.levelLabel}</Text>
        </View>
      ) : null}

      <Button
        label={saving ? "Saving…" : "Save changes"}
        fullWidth
        loading={saving}
        disabled={!dirty || saving || uploading}
        onPress={() => void handleSave()}
      />

      <Sheet visible={photoSheet} title="Profile photo" onClose={() => setPhotoSheet(false)}>
        <SheetRows>
          <ListRow title="Take photo" leadingIcon="camera-01" showDivider onPress={() => void launchPicker("camera")} />
          <ListRow title="Choose from library" leadingIcon="image-01" showDivider={hasAvatar} onPress={() => void launchPicker("library")} />
          {hasAvatar ? (
            <AccountRow
              title="Remove photo"
              icon="delete-02"
              tone="destructive"
              onPress={() => {
                setPhotoSheet(false);
                setConfirmRemove(true);
              }}
            />
          ) : null}
        </SheetRows>
      </Sheet>

      <Sheet visible={confirmRemove} title="Remove photo" onClose={() => setConfirmRemove(false)}>
        <View style={styles.sheetBody}>
          <Text variant="body" tone="muted">
            Remove your profile photo and use your initials instead?
          </Text>
          <Button label="Remove photo" variant="destructive" fullWidth onPress={() => void handleRemovePhoto()} />
          <Button label="Cancel" variant="secondary" fullWidth onPress={() => setConfirmRemove(false)} />
        </View>
      </Sheet>

      <AvatarCropModal
        source={cropSource}
        busy={uploading}
        error={photoError}
        onCancel={() => {
          setCropSource(null);
          setPhotoError(null);
        }}
        onConfirm={(cropped) => void handleConfirmCrop(cropped)}
      />
    </AccountFrame>
  );
}

const styles = StyleSheet.create({
  avatarBlock: { alignItems: "center", gap: SPACING.sm },
  photoButton: { alignSelf: "center" },
  form: { gap: SPACING.md },
  levelCard: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sheetBody: { gap: SPACING.sm, paddingBottom: SPACING.md },
});
