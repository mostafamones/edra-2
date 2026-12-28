import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import {
  ArtworkBanner,
  Button,
  Hairline,
  Icon,
  InlineFeedback,
  LAYOUT,
  ListRow,
  RADII,
  SPACING,
  Sheet,
  SheetRows,
  SkeletonBlock,
  Text,
  useTheme,
} from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { yearSpan } from "../academy/messages.ts";
import { HOME_INSET } from "../home/HomeChrome.tsx";
import { AccountFrame, AccountHeader, CircleIconButton } from "./AccountHeader.tsx";
import { AccountRow } from "./AccountRow.tsx";
import { AvatarView } from "./AvatarView.tsx";
import { academyCardSubtitle, type ProfileAcademyCard, type ProfileModel } from "./profileModel.ts";

export type AcademicNotesSeam = Readonly<{
  unreadCount: number;
  onOpen: () => void;
}>;

export function ProfileScreen({
  model,
  academicNotes = null,
  onBack,
  onEditProfile,
  onOpenStudentId,
  onOpenPhoneNumbers,
  onOpenSettings,
  onOpenSecurity,
  onSignOut,
}: {
  model: ProfileModel;
  /** Optional seam for the upcoming Academic notes phase; hidden when unbound. */
  academicNotes?: AcademicNotesSeam | null;
  onBack: () => void;
  onEditProfile: () => void;
  onOpenStudentId?: (academyId: string | null) => void;
  onOpenPhoneNumbers: () => void;
  onOpenSettings: () => void;
  onOpenSecurity: () => void;
  onSignOut: () => void;
}) {
  const state = useModel(model);
  const { colors } = useTheme();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [selectedAcademy, setSelectedAcademy] = useState<ProfileAcademyCard | null>(null);

  const account = state.account;
  const displayName = account?.name ?? account?.fullName ?? null;
  const hasAnyId = state.academies.some((a) => a.hasId);

  const handleAcademyPress = (card: ProfileAcademyCard) => {
    if (card.hasId && onOpenStudentId) {
      onOpenStudentId(card.id);
    } else {
      setSelectedAcademy(card);
    }
  };

  return (
    <AccountFrame
      refreshing={state.refreshing}
      onRefresh={state.phase === "ready" ? () => model.refresh() : undefined}
    >
      <AccountHeader
        title="Profile"
        onBack={onBack}
        backLabel="Back to Home"
        right={
          <CircleIconButton
            icon="user-edit-01"
            label="Edit profile"
            onPress={onEditProfile}
            disabled={state.phase !== "ready"}
          />
        }
      />

      {state.phase === "loading" ? <ProfileSkeleton /> : null}
      {state.phase === "failed" ? (
        <InlineFeedback tone="danger" title={state.error ?? "Couldn’t load your profile."} actionLabel="Try again" onAction={() => model.retry()} />
      ) : null}
      {state.phase === "blocked" ? (
        <InlineFeedback tone="warning" title={state.error ?? ""} actionLabel="Sign out" onAction={onSignOut} />
      ) : null}

      {state.phase === "ready" && account ? (
        <>
          {state.refreshError ? (
            <InlineFeedback tone="warning" title={state.refreshError} actionLabel="Try again" onAction={() => model.refresh()} />
          ) : null}

          <View style={styles.identity}>
            <AvatarView name={displayName} avatarUrl={account.avatarUrl} size={92} accessibilityLabel={displayName ? `${displayName} profile photo` : "Profile photo"} />
            <Text variant="title" numberOfLines={2} style={styles.name}>
              {displayName ?? "Student"}
            </Text>
            {account.levelLabel ? (
              <Text variant="body" tone="muted" numberOfLines={1}>
                {account.levelLabel}
              </Text>
            ) : null}
          </View>

          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text variant="section" accessibilityRole="header">
                My academies
              </Text>
              {hasAnyId && onOpenStudentId ? (
                <Pressable
                  onPress={() => onOpenStudentId(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Student ID"
                  style={({ pressed }) => [
                    styles.idPill,
                    { backgroundColor: colors.surfaceMuted, opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  <Icon name="qr-code" size={18} color={colors.foreground} />
                  <Text variant="label">Student ID</Text>
                </Pressable>
              ) : null}
            </View>

            {state.academies.length > 0 ? (
              <View style={styles.academyList}>
                {state.academies.map((card) => (
                  <AcademyBannerCard key={card.id} card={card} onPress={() => handleAcademyPress(card)} />
                ))}
              </View>
            ) : (
              <View style={[styles.emptyCard, { borderColor: colors.border }]}>
                <Text variant="body" tone="muted">
                  No connected academies
                </Text>
              </View>
            )}
          </View>

          {academicNotes ? (
            <AccountRow
              title="Academic notes"
              icon="notebook"
              showChevron
              trailing={
                academicNotes.unreadCount > 0 ? (
                  <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
                    <Text variant="caption" style={{ color: colors.primaryForeground, fontWeight: "700" }}>
                      {academicNotes.unreadCount > 99 ? "99+" : String(academicNotes.unreadCount)}
                    </Text>
                  </View>
                ) : undefined
              }
              onPress={academicNotes.onOpen}
            />
          ) : null}

          <View style={styles.bleedDivider}>
            <Hairline />
          </View>

          <View style={styles.accountSection}>
            <Text variant="section" accessibilityRole="header" style={styles.accountTitle}>
              Account
            </Text>
            <View>
              <AccountRow title="Phone numbers" icon="smart-phone-01" showChevron showDivider onPress={onOpenPhoneNumbers} />
              <AccountRow title="Settings" icon="settings-02" showChevron showDivider onPress={onOpenSettings} />
              <AccountRow title="Security" icon="shield-01" showChevron showDivider onPress={onOpenSecurity} />
              <AccountRow title="Sign out" icon="logout-03" tone="destructive" onPress={() => setConfirmSignOut(true)} />
            </View>
          </View>
        </>
      ) : null}

      <Sheet visible={confirmSignOut} title="Sign out" onClose={() => setConfirmSignOut(false)}>
        <View style={styles.sheetBody}>
          <Text variant="body" tone="muted">
            Sign out of Edra Student on this device?
          </Text>
          <View style={styles.sheetActions}>
            <Button
              label="Sign out"
              variant="destructive"
              fullWidth
              onPress={() => {
                setConfirmSignOut(false);
                onSignOut();
              }}
            />
            <Button label="Cancel" variant="secondary" fullWidth onPress={() => setConfirmSignOut(false)} />
          </View>
        </View>
      </Sheet>

      <Sheet visible={Boolean(selectedAcademy)} title={selectedAcademy?.name ?? "Academy"} onClose={() => setSelectedAcademy(null)}>
        {selectedAcademy ? (
          <SheetRows>
            {selectedAcademy.recordName ? <ListRow title="Name" trailingTitle={selectedAcademy.recordName} showDivider /> : null}
            {selectedAcademy.levelName ? <ListRow title="Level" trailingTitle={selectedAcademy.levelName} showDivider /> : null}
            {selectedAcademy.trackName ? <ListRow title="Track" trailingTitle={selectedAcademy.trackName} showDivider /> : null}
            {selectedAcademy.groupName ? <ListRow title="Group" trailingTitle={selectedAcademy.groupName} showDivider /> : null}
            {selectedAcademy.startYear ? <ListRow title="Academic year" trailingTitle={yearSpan(selectedAcademy.startYear)} showDivider /> : null}
            <ListRow title="Status" trailingTitle={academyCardSubtitle(selectedAcademy) ?? "Active"} />
          </SheetRows>
        ) : null}
      </Sheet>
    </AccountFrame>
  );
}

function AcademyBannerCard({ card, onPress }: { card: ProfileAcademyCard; onPress: () => void }) {
  const subtitle = academyCardSubtitle(card);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[card.name, subtitle].filter(Boolean).join(", ")}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
    >
      <ArtworkBanner artwork={card.bannerArtwork} color={card.bannerColor} variant="banner" minHeight={96} accessibilityLabel="">
        <View style={styles.bannerContent}>
          <View style={styles.bannerTitleRow}>
            <Text variant="section" tone="onBanner" numberOfLines={2} style={styles.bannerTitle}>
              {card.name}
            </Text>
            <Icon name="chevron-right" size={18} color="rgba(255,255,255,0.85)" />
          </View>
          {subtitle ? (
            <Text variant="caption" tone="onBanner" numberOfLines={1} style={styles.bannerSubtitle}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </ArtworkBanner>
    </Pressable>
  );
}

function ProfileSkeleton() {
  return (
    <View style={styles.skeleton} accessible accessibilityLabel="Loading profile">
      <SkeletonBlock height={92} width={92} style={{ borderRadius: RADII.pill }} />
      <SkeletonBlock height={24} width={160} />
      <SkeletonBlock height={16} width={120} />
      <SkeletonBlock height={96} width="100%" style={{ marginTop: SPACING.md }} />
      <SkeletonBlock height={96} width="100%" />
    </View>
  );
}

const styles = StyleSheet.create({
  identity: { alignItems: "center", gap: 2, paddingTop: SPACING.xs },
  name: { textAlign: "center", marginTop: SPACING.sm },
  section: { gap: SPACING.sm },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: LAYOUT.minTapTarget },
  idPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    minHeight: 36,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.pill,
  },
  academyList: { gap: SPACING.sm, marginHorizontal: -SPACING.xxs },
  emptyCard: {
    borderWidth: 1,
    borderRadius: RADII.lg,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.lg,
    alignItems: "center",
  },
  bannerContent: { justifyContent: "center", gap: 4, paddingVertical: SPACING.xs },
  bannerTitleRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  bannerTitle: { flexShrink: 1 },
  bannerSubtitle: { opacity: 0.85 },
  unreadBadge: {
    minWidth: 24,
    height: 24,
    borderRadius: RADII.pill,
    paddingHorizontal: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  bleedDivider: { marginHorizontal: -HOME_INSET, marginVertical: -SPACING.xs },
  accountSection: { gap: SPACING.xs },
  accountTitle: { marginBottom: SPACING.xxs },
  sheetBody: { gap: SPACING.md, paddingBottom: SPACING.md },
  sheetActions: { gap: SPACING.sm },
  skeleton: { alignItems: "center", gap: SPACING.sm, paddingTop: SPACING.sm },
});
