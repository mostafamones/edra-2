import { requireNativeView, requireOptionalNativeModule } from "expo";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, Image, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View, type ViewProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { ConnectedAcademy } from "../../api/academies.ts";
import type { AccountScope } from "../../core/scope.ts";
import { Button, Icon, LAYOUT, ListRow, RADII, SPACING, Sheet, SheetRows, Text, useTheme } from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { JoinChoices } from "../joining/JoiningScreens.tsx";
import { StudentSummaryModel, type StudentSummarySource } from "./seams.ts";
import { ALL_ACADEMIES, academySelection, accessLabel, greeting, homeDate, initials, sameSelection, watchLocalDate, type HomeSelection } from "./selection.ts";

const SHEET_DISMISS_MS = 450;
/** Home's horizontal content inset; rows bleed past it to full-width hairlines. */
export const HOME_INSET = LAYOUT.screenInset + SPACING.xs;

/** The student summary (preferred name, unread) for one Home mount; `null` until the upcoming API is bound. */
export function useStudentSummary(source: StudentSummarySource | null | undefined, scope: AccountScope, refreshCount = 0) {
  const [model] = useState(() => new StudentSummaryModel(source, scope));
  useEffect(() => () => model.dispose(), [model]);
  useEffect(() => model.load(), [model, refreshCount]);
  return useModel(model).summary;
}

const StatusBlur = Platform.OS === "ios" && requireOptionalNativeModule("EdraStatusBlur")
  ? requireNativeView<ViewProps & { dark: boolean }>("EdraStatusBlur")
  : null;

/** Home's scrolling canvas: safe areas, the content inset and, when ready, native pull-to-refresh. */
export function HomeFrame({ children, tabbed = false, refreshing = false, onRefresh }: { children: ReactNode; tabbed?: boolean; refreshing?: boolean; onRefresh?: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const isAndroid = Platform.OS === "android";
  return (
    <View collapsable={false} style={[frameStyles.screen, { backgroundColor: colors.background, paddingTop: isAndroid ? insets.top : 0 }]}>
      <ScrollView
        contentContainerStyle={[
          frameStyles.content,
          {
            paddingTop: SPACING.xs,
            paddingBottom: (tabbed && isAndroid ? 0 : tabbed ? Math.max(insets.bottom, 84) : insets.bottom) + SPACING.xl,
          },
        ]}
        contentInset={isAndroid ? undefined : { top: insets.top }}
        contentOffset={isAndroid ? undefined : { x: 0, y: -insets.top }}
        scrollIndicatorInsets={isAndroid ? undefined : { top: insets.top }}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        automaticallyAdjustsScrollIndicatorInsets={false}
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.mutedForeground} colors={[colors.primary]} progressBackgroundColor={colors.surfaceElevated} /> : undefined}
      >
        {children}
      </ScrollView>
      {StatusBlur && insets.top > 0 && (
        <StatusBlur
          pointerEvents="none"
          dark={colors.scheme === "dark"}
          style={[frameStyles.status, { height: insets.top }]}
        />
      )}
    </View>
  );
}

/** The header row: `leading` (academy selector or wordmark), optional search trigger, optional ID shortcut and avatar. */
export function HomeHeader({
  leading,
  onOpenSearch,
  onOpenId,
  preferredName,
  avatarUrl = null,
  onOpenAccount,
}: {
  leading: ReactNode;
  onOpenSearch?: () => void;
  onOpenId?: () => void;
  preferredName: string | null;
  avatarUrl?: string | null;
  onOpenAccount: () => void;
}) {
  return (
    <View style={styles.header}>
      <View style={styles.headerLeading}>{leading}</View>
      {onOpenSearch ? <SearchShortcut onPress={onOpenSearch} /> : null}
      {onOpenId ? <IdShortcut onPress={onOpenId} /> : null}
      <Avatar preferredName={preferredName} avatarUrl={avatarUrl} onPress={onOpenAccount} />
    </View>
  );
}

function SearchShortcut({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Search"
      hitSlop={4}
      style={({ pressed }) => [styles.searchButton, { backgroundColor: colors.surfaceMuted, opacity: pressed ? 0.7 : 1 }]}
    >
      <Icon name="search-01" size={20} color={colors.foreground} opticallyCenter />
    </Pressable>
  );
}

export function Wordmark() {
  return (
    <Text variant="title" accessibilityRole="header">
      Edra
    </Text>
  );
}

function IdShortcut({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Student ID"
      hitSlop={4}
      style={({ pressed }) => [styles.idButton, { backgroundColor: colors.surfaceMuted, opacity: pressed ? 0.7 : 1 }]}
    >
      <Icon name="qr-code" size={20} color={colors.foreground} />
      <Text variant="bodyStrong">ID</Text>
    </Pressable>
  );
}

/** The profile picture when one loads, else the preferred name's initials, else the account icon. */
export function Avatar({ preferredName, avatarUrl, onPress }: { preferredName: string | null; avatarUrl: string | null; onPress: () => void }) {
  const { colors } = useTheme();
  const letters = initials(preferredName);
  // Remembered per URL: a signed URL that failed (expired) never blocks the renewed one.
  const [failed, setFailed] = useState<string | null>(null);
  const picture = avatarUrl && avatarUrl !== failed ? avatarUrl : null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Account"
      hitSlop={4}
      style={({ pressed }) => [styles.avatar, { backgroundColor: colors.primaryTint, opacity: pressed ? 0.7 : 1 }]}
    >
      {picture ? (
        <Image key={picture} source={{ uri: picture }} accessible={false} onError={() => setFailed(picture)} style={styles.avatarImage} />
      ) : letters ? (
        <Text variant="label" style={{ color: colors.primaryTintForeground }} maxFontSizeMultiplier={1.4}>
          {letters}
        </Text>
      ) : (
        <Icon name="user-circle" size={24} color={colors.primaryTintForeground} />
      )}
    </Pressable>
  );
}

function useLocalDate(): Date {
  const [now, setNow] = useState(() => new Date());
  const initialRef = useRef(now);
  useEffect(
    () =>
      watchLocalDate(initialRef.current, setNow, {
        now: () => new Date(),
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (id) => clearTimeout(id),
        subscribeForeground: (onForeground) => {
          const subscription = AppState.addEventListener("change", (state) => {
            if (state === "active") onForeground();
          });
          return () => subscription.remove();
        },
      }),
    [],
  );
  return now;
}

/** The date, the greeting and, when Notifications is bound, the bell with an unread dot only when needed. */
export function Greeting({ preferredName, onOpenNotifications, hasUnread }: { preferredName: string | null; onOpenNotifications?: () => void; hasUnread?: boolean | null }) {
  const now = useLocalDate();
  return (
    <View style={styles.greetingRow}>
      <View style={styles.greetingText}>
        <Text variant="caption" tone="muted">
          {homeDate(now)}
        </Text>
        <Text variant="display" accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
          {greeting(preferredName)}
        </Text>
      </View>
      {onOpenNotifications ? <Bell onPress={onOpenNotifications} unread={hasUnread === true} /> : null}
    </View>
  );
}

function Bell({ onPress, unread }: { onPress: () => void; unread: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={unread ? "Notifications, unread" : "Notifications"}
      hitSlop={4}
      style={({ pressed }) => [styles.bell, { backgroundColor: colors.surfaceMuted, opacity: pressed ? 0.7 : 1 }]}
    >
      <Icon name="notification-02" size={22} color={colors.foreground} />
      {unread ? <View style={[styles.dot, { backgroundColor: colors.primary, borderColor: colors.surfaceMuted }]} /> : null}
    </Pressable>
  );
}

/** The academy selector: the selected academy or All academies, opening the academies sheet. */
export function AcademySelector({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}, change academy`}
      hitSlop={4}
      style={({ pressed }) => [styles.selector, { opacity: pressed ? 0.7 : 1 }]}
    >
      <Icon name="school-01" size={20} color={colors.foreground} />
      <Text variant="bodyStrong" numberOfLines={1} style={styles.selectorName}>
        {label}
      </Text>
      <Icon name="arrow-down-01" size={18} color={colors.mutedForeground} />
    </Pressable>
  );
}

/** Account actions behind the avatar. Profile replaces this sheet in a later milestone. */
export function AccountSheet({ visible, onClose, onSignOut }: { visible: boolean; onClose: () => void; onSignOut: () => void }) {
  return (
    <Sheet visible={visible} title="Account" onClose={onClose}>
      <View style={styles.sheetBody}>
        <Button
          label="Sign out"
          variant="destructive"
          fullWidth
          onPress={() => {
            onClose();
            onSignOut();
          }}
        />
      </View>
    </Sheet>
  );
}

/** Switch between All academies (with more than one) and each academy, or join another academy. */
export function AcademiesSheet({
  visible,
  onClose,
  academies,
  selection,
  offersAll,
  onSelect,
  onScan,
  onPaste,
}: {
  visible: boolean;
  onClose: () => void;
  academies: readonly ConnectedAcademy[];
  selection: HomeSelection | null;
  offersAll: boolean;
  onSelect: (selection: HomeSelection) => void;
  onScan: () => void;
  onPaste: () => void;
}) {
  const rows: { key: string; title: string; subtitle?: string; selection: HomeSelection }[] = [
    ...(offersAll ? [{ key: "all", title: "All academies", selection: ALL_ACADEMIES }] : []),
    ...academies.map((academy) => ({ key: academy.id, title: academy.name, subtitle: accessLabel(academy.access) ?? undefined, selection: academySelection(academy.id) })),
  ];
  // The scanner route and the paste sheet are presented once this sheet has finished dismissing (iOS
  // can't present over a dismissing page sheet).
  const pendingAction = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (pendingAction.current !== null) clearTimeout(pendingAction.current);
  }, []);
  const afterClosing = (action: () => void) => {
    if (pendingAction.current !== null) return;
    onClose();
    pendingAction.current = setTimeout(() => {
      pendingAction.current = null;
      action();
    }, Platform.OS === "ios" ? SHEET_DISMISS_MS : 0);
  };
  const choose = (next: HomeSelection) => {
    onClose();
    onSelect(next);
  };
  return (
    <Sheet visible={visible} title="Academies" onClose={onClose} scrollable>
      <SheetRows>
        {rows.map((row, index) => {
          const selected = selection !== null && sameSelection(selection, row.selection);
          return (
            <ListRow
              key={row.key}
              title={row.title}
              subtitle={row.subtitle}
              leadingIcon={row.selection.kind === "all" ? "home-07" : "school-01"}
              trailing={selected ? <SelectedMark /> : undefined}
              accessibilityLabel={selected ? `${row.title}, selected` : row.title}
              showDivider={index < rows.length - 1}
              onPress={() => choose(row.selection)}
            />
          );
        })}
      </SheetRows>
      <View style={styles.sheetJoin}>
        <Text variant="section" accessibilityRole="header">
          Join another academy
        </Text>
        <JoinChoices onScan={() => afterClosing(onScan)} onPaste={() => afterClosing(onPaste)} />
      </View>
    </Sheet>
  );
}

function SelectedMark() {
  const { colors } = useTheme();
  return <Icon name="tick-02" size={20} color={colors.primary} />;
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: SPACING.xs, minHeight: LAYOUT.minTapTarget },
  headerLeading: { flex: 1, flexDirection: "row", alignItems: "center" },
  selector: { flexDirection: "row", alignItems: "center", gap: SPACING.xs, flexShrink: 1, minHeight: LAYOUT.minTapTarget },
  selectorName: { flexShrink: 1 },
  searchButton: {
    width: LAYOUT.minTapTarget,
    height: LAYOUT.minTapTarget,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  idButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    minHeight: LAYOUT.minTapTarget,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.pill,
  },
  avatar: { width: LAYOUT.minTapTarget, height: LAYOUT.minTapTarget, borderRadius: RADII.pill, alignItems: "center", justifyContent: "center" },
  avatarImage: { width: LAYOUT.minTapTarget, height: LAYOUT.minTapTarget, borderRadius: RADII.pill },
  greetingRow: { flexDirection: "row", alignItems: "flex-end", gap: SPACING.sm },
  greetingText: { flex: 1, gap: SPACING.xxs },
  bell: { width: LAYOUT.minTapTarget, height: LAYOUT.minTapTarget, borderRadius: RADII.pill, alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", top: 9, right: 10, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  sheetBody: { paddingBottom: SPACING.md },
  sheetJoin: { gap: SPACING.sm, paddingBottom: SPACING.md },
});

const frameStyles = StyleSheet.create({
  status: { position: "absolute", top: 0, left: 0, right: 0 },
  screen: { flex: 1 },
  content: { flexGrow: 1, width: "100%", maxWidth: 560, alignSelf: "center", paddingHorizontal: HOME_INSET, gap: SPACING.lg },
});
