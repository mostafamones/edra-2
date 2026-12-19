import { useState } from "react";
import { Platform, StyleSheet, Switch, View } from "react-native";

import {
  REMINDER_MINUTES,
  failureMessage,
  type AccountService,
  type ReminderMinutes,
  type ServerPreferencesPatch,
} from "../../api/account.ts";
import type { AccountScope } from "../../core/scope.ts";
import { Icon, InlineFeedback, ListRow, SPACING, Sheet, SheetRows, Text, useTheme } from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { AccountFrame, AccountHeader } from "../account/AccountHeader.tsx";
import { AccountRow } from "../account/AccountRow.tsx";
import { reminderLabel, type PreferencesStore } from "./preferences.ts";
import type { PushPermissionStatus } from "./pushPermission.ts";

export function PushSettingsScreen({
  service,
  scope,
  preferences,
  pushStatus,
  onRequestPermission,
  onOpenSettings,
  onBack,
}: {
  service: AccountService;
  scope: AccountScope;
  preferences: PreferencesStore;
  pushStatus: PushPermissionStatus;
  onRequestPermission: () => void;
  onOpenSettings: () => void;
  onBack: () => void;
}) {
  const { colors } = useTheme();
  const prefs = useModel(preferences).value;
  const switchTrackFalse =
    Platform.OS === "android" && colors.scheme === "light" ? colors.inputBorder : colors.surfaceMuted;
  const switchThumbColor = Platform.OS === "android" ? "#FFFFFF" : undefined;
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reminderPicker, setReminderPicker] = useState(false);

  const commitPatch = async (patch: ServerPreferencesPatch) => {
    setError(null);
    const previous = preferences.applyLocalPatch(scope, patch);
    setSaving(true);
    const res = await service.updatePreferences(patch, { scope });
    if (!scope.isActive) return;
    setSaving(false);
    if (!res.ok) {
      if (res.error.kind === "cancelled" || res.error.kind === "unauthenticated") return;
      preferences.applyServer(scope, previous);
      setError(failureMessage(res.error));
      return;
    }
    preferences.applyServer(scope, res.value);
  };

  return (
    <AccountFrame gap={SPACING.md}>
      <AccountHeader title="Push notifications" onBack={onBack} backLabel="Back to Settings" />

      {pushStatus === "denied" ? (
        <InlineFeedback
          tone="warning"
          title="Notifications are turned off for Edra Student on this device. In-app notices stay available."
          actionLabel="Open Settings"
          onAction={onOpenSettings}
        />
      ) : pushStatus === "restricted" ? (
        <InlineFeedback
          tone="warning"
          title="Notifications are restricted on this device. In-app notices stay available."
        />
      ) : pushStatus === "undetermined" ? (
        <InlineFeedback
          tone="info"
          title="Allow notifications to receive alerts on this device."
          actionLabel="Enable"
          onAction={onRequestPermission}
        />
      ) : pushStatus === "unavailable" ? (
        <InlineFeedback
          tone="info"
          title="Manage system notification permission in your device settings. Preferences below apply across all academies."
          actionLabel="Open Settings"
          onAction={onOpenSettings}
        />
      ) : null}

      {error ? <InlineFeedback tone="danger" title={error} /> : null}

      <View>
        <Text variant="section" accessibilityRole="header" style={styles.sectionTitle}>
          Categories
        </Text>
        <AccountRow
          title="Classes & reminders"
          icon="calendar-clock"
          showDivider
          trailing={
            <Switch
              value={prefs.pushClasses}
              disabled={saving}
              onValueChange={(value) => void commitPatch({ pushClasses: value })}
              accessibilityLabel="Classes and reminders"
              trackColor={{ false: switchTrackFalse, true: colors.primary }}
              thumbColor={switchThumbColor}
              ios_backgroundColor={colors.surfaceMuted}
            />
          }
        />
        <AccountRow
          title="Assignments"
          icon="file-edit"
          showDivider
          trailing={
            <Switch
              value={prefs.pushAssignments}
              disabled={saving}
              onValueChange={(value) => void commitPatch({ pushAssignments: value })}
              accessibilityLabel="Assignments"
              trackColor={{ false: switchTrackFalse, true: colors.primary }}
              thumbColor={switchThumbColor}
              ios_backgroundColor={colors.surfaceMuted}
            />
          }
        />
        <AccountRow
          title="Exams & results"
          icon="trophy"
          showDivider
          trailing={
            <Switch
              value={prefs.pushExams}
              disabled={saving}
              onValueChange={(value) => void commitPatch({ pushExams: value })}
              accessibilityLabel="Exams and results"
              trackColor={{ false: switchTrackFalse, true: colors.primary }}
              thumbColor={switchThumbColor}
              ios_backgroundColor={colors.surfaceMuted}
            />
          }
        />
        <AccountRow
          title="Announcements"
          icon="megaphone-01"
          trailing={
            <Switch
              value={prefs.pushAnnouncements}
              disabled={saving}
              onValueChange={(value) => void commitPatch({ pushAnnouncements: value })}
              accessibilityLabel="Announcements"
              trackColor={{ false: switchTrackFalse, true: colors.primary }}
              thumbColor={switchThumbColor}
              ios_backgroundColor={colors.surfaceMuted}
            />
          }
        />
      </View>

      <View>
        <Text variant="section" accessibilityRole="header" style={styles.sectionTitle}>
          Timing
        </Text>
        <AccountRow
          title="Class reminder"
          icon="clock-01"
          trailingText={reminderLabel(prefs.classReminderMinutes)}
          showChevron
          onPress={() => setReminderPicker(true)}
        />
      </View>

      <Sheet visible={reminderPicker} title="Class reminder" onClose={() => setReminderPicker(false)}>
        <SheetRows>
          {REMINDER_MINUTES.map((minutes: ReminderMinutes, index) => {
            const selected = prefs.classReminderMinutes === minutes;
            const label = reminderLabel(minutes);
            return (
              <ListRow
                key={minutes}
                title={label}
                trailing={selected ? <Icon name="tick-02" size={20} color={colors.primary} /> : undefined}
                accessibilityLabel={selected ? `${label}, selected` : label}
                showDivider={index < REMINDER_MINUTES.length - 1}
                onPress={() => {
                  setReminderPicker(false);
                  if (!selected) void commitPatch({ classReminderMinutes: minutes });
                }}
              />
            );
          })}
        </SheetRows>
      </Sheet>
    </AccountFrame>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { marginBottom: SPACING.xxs },
});
