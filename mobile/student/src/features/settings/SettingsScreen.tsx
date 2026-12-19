import { useState } from "react";
import { Image, Platform, Pressable, StyleSheet, Switch, View } from "react-native";

import {
  ACCOUNT_PLAYBACK_SPEEDS,
  TIME_FORMATS,
  failureMessage,
  type AccountPlaybackSpeed,
  type AccountService,
  type ServerPreferencesPatch,
  type TimeFormat,
} from "../../api/account.ts";
import type { AccountScope } from "../../core/scope.ts";
import {
  Button,
  Icon,
  InlineFeedback,
  ListRow,
  RADII,
  SPACING,
  Sheet,
  SheetRows,
  Text,
  useTheme,
  type ThemePreference,
} from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { AccountFrame, AccountHeader } from "../account/AccountHeader.tsx";
import { AccountRow } from "../account/AccountRow.tsx";
import { speedLabel } from "../player/preferences.ts";
import { pushSummaryLabel, timeFormatLabel, type PreferencesStore } from "./preferences.ts";
import type { PushPermissionStatus } from "./pushPermission.ts";
import type { SearchHistoryStore } from "./searchHistory.ts";

const APPEARANCE_OPTIONS: readonly { value: ThemePreference; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

const PREVIEW_ART = require("../../design/artwork/generated/physics--orbit.png");

export function SettingsScreen({
  service,
  scope,
  preferences,
  searchHistory,
  pushStatus,
  onBack,
  onOpenPushSettings,
}: {
  service: AccountService;
  scope: AccountScope;
  preferences: PreferencesStore;
  searchHistory: SearchHistoryStore;
  pushStatus: PushPermissionStatus;
  onBack: () => void;
  onOpenPushSettings: () => void;
}) {
  const { colors, preference, setPreference } = useTheme();
  const prefs = useModel(preferences).value;
  const switchTrackFalse =
    Platform.OS === "android" && colors.scheme === "light" ? colors.inputBorder : colors.surfaceMuted;
  const switchThumbColor = Platform.OS === "android" ? "#FFFFFF" : undefined;
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [picker, setPicker] = useState<"time" | "speed" | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [saving, setSaving] = useState(false);

  const selectAppearance = (next: ThemePreference) => {
    setNotice(null);
    preferences.setAppearance(next);
    setPreference(next);
  };

  const commitPatch = async (patch: ServerPreferencesPatch) => {
    setError(null);
    setNotice(null);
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

  const handleClearHistory = async () => {
    setConfirmClear(false);
    await searchHistory.clear();
    setNotice("Search history cleared.");
  };

  return (
    <AccountFrame gap={SPACING.md}>
      <AccountHeader title="Settings" onBack={onBack} backLabel="Back to Profile" />

      {error ? <InlineFeedback tone="danger" title={error} /> : null}
      {notice ? <InlineFeedback tone="success" title={notice} /> : null}

      <View style={styles.section}>
        <Text variant="section" accessibilityRole="header">
          Appearance
        </Text>
        <View style={styles.appearanceRow} accessibilityRole="radiogroup" accessibilityLabel="Appearance">
          {APPEARANCE_OPTIONS.map((option) => (
            <AppearanceOption
              key={option.value}
              option={option.value}
              label={option.label}
              selected={preference === option.value}
              onPress={() => selectAppearance(option.value)}
            />
          ))}
        </View>
      </View>

      <View style={styles.group}>
        <AccountRow
          title="Time format"
          icon="clock-01"
          trailingText={timeFormatLabel(prefs.timeFormat)}
          showChevron
          onPress={() => setPicker("time")}
        />
      </View>

      <View style={styles.group}>
        <Text variant="section" accessibilityRole="header" style={styles.groupTitle}>
          Lessons
        </Text>
        <AccountRow
          title="Auto-advance"
          icon="next"
          showDivider
          trailing={
            <Switch
              value={prefs.autoAdvance}
              disabled={saving}
              onValueChange={(value) => void commitPatch({ autoAdvance: value })}
              accessibilityLabel="Auto-advance"
              trackColor={{ false: switchTrackFalse, true: colors.primary }}
              thumbColor={switchThumbColor}
              ios_backgroundColor={colors.surfaceMuted}
            />
          }
        />
        <AccountRow
          title="Playback speed"
          icon="dashboard-speed-01"
          trailingText={speedLabel(prefs.playbackSpeed)}
          showChevron
          onPress={() => setPicker("speed")}
        />
      </View>

      <View style={styles.group}>
        <Text variant="section" accessibilityRole="header" style={styles.groupTitle}>
          Notifications
        </Text>
        <AccountRow
          title="Push notifications"
          icon="notification-02"
          trailingText={pushSummaryLabel(prefs, pushStatus)}
          showChevron
          onPress={onOpenPushSettings}
        />
      </View>

      <View style={styles.group}>
        <Text variant="section" accessibilityRole="header" style={styles.groupTitle}>
          Search
        </Text>
        <AccountRow
          title="Save recent searches"
          icon="search-01"
          showDivider
          trailing={
            <Switch
              value={prefs.saveRecentSearches}
              disabled={saving}
              onValueChange={(value) => void commitPatch({ saveRecentSearches: value })}
              accessibilityLabel="Save recent searches"
              trackColor={{ false: switchTrackFalse, true: colors.primary }}
              thumbColor={switchThumbColor}
              ios_backgroundColor={colors.surfaceMuted}
            />
          }
        />
        <AccountRow
          title="Clear search history"
          icon="search-remove"
          showChevron
          onPress={() => setConfirmClear(true)}
        />
      </View>

      <Sheet visible={picker === "time"} title="Time format" onClose={() => setPicker(null)}>
        <SheetRows>
          {TIME_FORMATS.map((fmt: TimeFormat, index) => {
            const selected = prefs.timeFormat === fmt;
            return (
              <ListRow
                key={fmt}
                title={timeFormatLabel(fmt)}
                subtitle={fmt === "12h" ? "4:30 PM" : "16:30"}
                trailing={selected ? <Icon name="tick-02" size={20} color={colors.primary} /> : undefined}
                accessibilityLabel={selected ? `${timeFormatLabel(fmt)}, selected` : timeFormatLabel(fmt)}
                showDivider={index < TIME_FORMATS.length - 1}
                onPress={() => {
                  setPicker(null);
                  if (!selected) void commitPatch({ timeFormat: fmt });
                }}
              />
            );
          })}
        </SheetRows>
      </Sheet>

      <Sheet visible={picker === "speed"} title="Playback speed" onClose={() => setPicker(null)}>
        <SheetRows>
          {ACCOUNT_PLAYBACK_SPEEDS.map((speed: AccountPlaybackSpeed, index) => {
            const selected = prefs.playbackSpeed === speed;
            return (
              <ListRow
                key={speed}
                title={speedLabel(speed)}
                trailing={selected ? <Icon name="tick-02" size={20} color={colors.primary} /> : undefined}
                accessibilityLabel={selected ? `${speedLabel(speed)}, selected` : speedLabel(speed)}
                showDivider={index < ACCOUNT_PLAYBACK_SPEEDS.length - 1}
                onPress={() => {
                  setPicker(null);
                  if (!selected) void commitPatch({ playbackSpeed: speed });
                }}
              />
            );
          })}
        </SheetRows>
      </Sheet>

      <Sheet visible={confirmClear} title="Clear search history" onClose={() => setConfirmClear(false)}>
        <View style={styles.sheetBody}>
          <Text variant="body" tone="muted">
            Remove your recent searches and recently viewed items from this device?
          </Text>
          <Button label="Clear search history" variant="destructive" fullWidth onPress={() => void handleClearHistory()} />
          <Button label="Cancel" variant="secondary" fullWidth onPress={() => setConfirmClear(false)} />
        </View>
      </Sheet>
    </AccountFrame>
  );
}

function AppearanceOption({
  option,
  label,
  selected,
  onPress,
}: {
  option: ThemePreference;
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const ringColor = selected ? colors.primary : colors.border;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      style={({ pressed }) => [styles.appearanceItem, { opacity: pressed ? 0.8 : 1 }]}
    >
      <View
        style={[
          styles.thumbOuter,
          {
            borderColor: ringColor,
            borderWidth: selected ? 2 : 1,
            padding: selected ? 3 : 0,
          },
        ]}
      >
        <View style={styles.thumbInner}>
          {option === "system" ? (
            <View style={styles.splitRow}>
              <View style={styles.splitHalf}>
                <MiniCanvas mode="light" />
              </View>
              <View style={styles.splitHalf}>
                <MiniCanvas mode="dark" alignRight />
              </View>
            </View>
          ) : (
            <MiniCanvas mode={option} />
          )}
          <View pointerEvents="none" style={styles.miniArtWrap}>
            <View style={styles.miniBanner}>
              <Image source={PREVIEW_ART} resizeMode="contain" style={styles.miniArt} accessible={false} />
            </View>
          </View>
        </View>
      </View>

      <View style={styles.radioRow}>
        {selected ? (
          <View style={[styles.radioChecked, { backgroundColor: colors.primary }]}>
            <Icon name="tick-02" size={12} color={colors.primaryForeground} />
          </View>
        ) : (
          <View style={[styles.radioUnchecked, { borderColor: colors.mutedForeground }]} />
        )}
        <Text variant="label" numberOfLines={1}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

function MiniCanvas({ mode, alignRight = false }: { mode: "light" | "dark"; alignRight?: boolean }) {
  const bg = mode === "light" ? "#FFFFFF" : "#121214";
  const bar = mode === "light" ? "#E2E4E8" : "#2D2E32";
  return (
    <View style={[styles.miniCanvas, { backgroundColor: bg, alignItems: alignRight ? "flex-end" : "flex-start" }]}>
      <View style={[styles.miniLine, { backgroundColor: bar, width: "68%" }]} />
      <View style={styles.miniSpacer} />
      <View style={[styles.miniLine, { backgroundColor: bar, width: "78%" }]} />
      <View style={[styles.miniLine, { backgroundColor: bar, width: "54%" }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACING.sm },
  appearanceRow: { flexDirection: "row", gap: SPACING.sm },
  appearanceItem: { flex: 1, alignItems: "center", gap: SPACING.xs },
  thumbOuter: { width: "100%", aspectRatio: 0.92, borderRadius: RADII.lg, overflow: "hidden" },
  thumbInner: { flex: 1, borderRadius: RADII.md, overflow: "hidden" },
  splitRow: { flex: 1, flexDirection: "row" },
  splitHalf: { flex: 1, overflow: "hidden" },
  miniCanvas: { flex: 1, paddingHorizontal: 8, paddingVertical: 10, justifyContent: "space-between" },
  miniLine: { height: 5, borderRadius: 3 },
  miniSpacer: { flex: 1, minHeight: 38 },
  miniArtWrap: { position: "absolute", left: 8, right: 8, top: 24, bottom: 30, justifyContent: "center" },
  miniBanner: { flex: 1, borderRadius: RADII.sm, backgroundColor: "#13402B", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  miniArt: { width: "86%", height: "86%" },
  radioRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  radioChecked: { width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  radioUnchecked: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5 },
  group: { marginTop: SPACING.xs },
  groupTitle: { marginBottom: SPACING.xxs },
  sheetBody: { gap: SPACING.sm, paddingBottom: SPACING.md },
});
