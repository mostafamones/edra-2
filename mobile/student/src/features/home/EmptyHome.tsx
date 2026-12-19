import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import type { AccountScope } from "../../core/scope.ts";
import { ArtworkBanner, InlineFeedback, RADII, SPACING, Text } from "../../design/index.ts";
import { useAnnounce } from "../registration/hooks.ts";
import { JoinChoices } from "../joining/JoiningScreens.tsx";
import { AccountSheet, Greeting, HomeFrame, HomeHeader, Wordmark, useStudentSummary } from "./HomeChrome.tsx";
import type { StudentSummarySource } from "./seams.ts";
import { useModel, useServices } from "../../services.tsx";

/**
 * Home with no connected academy (after Skip for now, or once none remains): the wordmark and avatar, the
 * date and greeting, and Join your first academy with Scan QR code and Paste invite link. No tab bar,
 * student ID, academy filter or search; the connected shell appears only after a successful enrollment.
 */
export function EmptyHome({
  scope,
  summarySource,
  onOpenProfile,
  onScan,
  onPaste,
  onSignOut,
  notice,
  footer,
}: {
  scope: AccountScope;
  summarySource?: StudentSummarySource | null;
  onOpenProfile?: () => void;
  onScan: () => void;
  onPaste: () => void;
  onSignOut: () => void;
  notice?: string | null;
  footer?: ReactNode;
}) {
  const { accountEvents } = useServices();
  const { version: accountRevision } = useModel(accountEvents);
  const summary = useStudentSummary(summarySource, scope, accountRevision);
  const [account, setAccount] = useState(false);
  const preferredName = summary?.preferredName ?? null;
  useAnnounce(notice);
  return (
    <HomeFrame>
      <HomeHeader leading={<Wordmark />} preferredName={preferredName} avatarUrl={summary?.avatarUrl ?? null} onOpenAccount={onOpenProfile ?? (() => setAccount(true))} />
      <Greeting preferredName={preferredName} />
      <View style={styles.body}>
        <ArtworkBanner artwork="languages/open-book" variant="tile" style={styles.art} accessibilityLabel="" />
        <Text variant="section" accessibilityRole="header" style={styles.center}>
          Join your first academy
        </Text>
        {notice ? <InlineFeedback tone="danger" title={notice} /> : null}
        <JoinChoices onScan={onScan} onPaste={onPaste} />
      </View>
      {footer}
      <AccountSheet visible={account} onClose={() => setAccount(false)} onSignOut={onSignOut} />
    </HomeFrame>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, justifyContent: "center", gap: SPACING.lg, width: "100%", maxWidth: 480, alignSelf: "center", paddingVertical: SPACING.xl },
  art: { width: 200, alignSelf: "center", borderRadius: RADII.xl },
  center: { textAlign: "center" },
});
