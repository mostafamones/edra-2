import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { InvitationPreview } from "../../api/invitationPreview.ts";
import type { JoinRecord } from "../../api/invitations.ts";
import {
  ArtworkBanner,
  Button,
  Hairline,
  Icon,
  InlineFeedback,
  LAYOUT,
  ListRow,
  LoadingState,
  RADII,
  SPACING,
  Sheet,
  SkeletonBlock,
  Text,
  TextField,
  useTheme,
  type IconName,
} from "../../design/index.ts";
import type { AcceptResult } from "../../links/intake.ts";
import { useModel } from "../../services.tsx";
import { AuthHeroAction, AuthScaffold, AuthWordmark } from "../auth/AuthScaffold.tsx";
import { useAnnounce } from "../registration/hooks.ts";
import type { InvitationPreviewModel } from "./invitationPreviewModel.ts";
import type { JoinFlow, JoinedAcademy, PreviewState } from "./joinFlow.ts";
import { JOIN_MESSAGES, academicYear, acceptMessage, exitMessage, previewErrorMessage } from "./messages.ts";

/** The hero artwork for a preview: the academy's banner (else its icon) and tint, or the fallback art. */
function heroArtwork(preview: InvitationPreview | null): { artwork: string | null; artworkColor: string | null } {
  if (!preview) return { artwork: null, artworkColor: null };
  return { artwork: preview.academy.bannerArtwork ?? preview.academy.icon, artworkColor: preview.academy.bannerColor };
}

const readyPreview = (state: PreviewState) => (state.status === "ready" ? state.preview : null);

/** "You're invited to join", the academy name and its open year. Placeholders while the preview loads. */
function InvitationHeading({ preview, loading, name }: { preview: InvitationPreview | null; loading: boolean; name?: string | null }) {
  const { colors } = useTheme();
  const academy = preview?.academy.name ?? name ?? null;
  if (!academy && loading) {
    return (
      <View style={styles.heading} accessible accessibilityLabel="Loading invitation">
        <SkeletonBlock height={16} width="45%" />
        <SkeletonBlock height={30} width="70%" />
        <SkeletonBlock height={16} width="50%" />
      </View>
    );
  }
  return (
    <View style={styles.heading}>
      <Text variant="label" tone="primary" style={styles.center}>
        You’re invited to join
      </Text>
      {academy ? (
        <Text variant="display" accessibilityRole="header" style={styles.center}>
          {academy}
        </Text>
      ) : null}
      {preview?.startYear ? (
        <View style={styles.year}>
          <Icon name="calendar-03" size={18} color={colors.mutedForeground} />
          <Text variant="bodyMedium" tone="muted">
            {academicYear(preview.startYear)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** A round close button over the hero, for cancelling the invitation. */
function HeroClose({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      hitSlop={4}
      style={({ pressed }) => [styles.close, { opacity: disabled ? 0.5 : pressed ? 0.7 : 1 }]}
    >
      <Icon name="cancel-01" size={20} color="#FFFFFF" />
    </Pressable>
  );
}

/**
 * Signed out with a pending invitation: the credential-free preview (academy artwork, name and year), then
 * Sign in or Create account. The invitation stays pending through both; Cancel discards it.
 */
export function SignedOutInvitation({
  model,
  onScan,
  onSignIn,
  onCreateAccount,
  onCancel,
  footer,
}: {
  model: InvitationPreviewModel;
  onScan?: () => void;
  onSignIn: () => void;
  onCreateAccount?: () => void;
  onCancel: () => void;
  footer?: ReactNode;
}) {
  const { state } = useModel(model);
  const preview = readyPreview(state);
  const failure = state.status === "failed" ? previewErrorMessage(state.error) : null;
  useAnnounce(failure);
  return (
    <AuthScaffold
      leading={<AuthWordmark />}
      trailing={<HeroClose label="Cancel invitation" onPress={onCancel} />}
      {...heroArtwork(preview)}
      actions={
        <>
          <Button label="Sign in" fullWidth onPress={onSignIn} />
          {onCreateAccount ? <Button label="Create account" variant="ghost" fullWidth onPress={onCreateAccount} /> : null}
        </>
      }
    >
      {state.status === "failed" && state.error === "invalid" ? (
        <>
          <InlineFeedback tone="danger" title={JOIN_MESSAGES.invalid} />
          {onScan ? <Button label="Scan another" variant="ghost" leadingIcon="qr-code" onPress={onScan} /> : null}
        </>
      ) : (
        <InvitationHeading preview={preview} loading={state.status === "loading"} />
      )}
      {failure && state.status === "failed" && state.error !== "invalid" ? (
        <InlineFeedback tone="danger" title={failure} actionLabel="Try again" onAction={() => model.retry()} />
      ) : null}
      {footer}
    </AuthScaffold>
  );
}

/** The academy record shown for explicit connection. The code appears only when the academy issued one. */
function RecordRows({ record }: { record: JoinRecord }) {
  const rows: [string, string][] = [["Name", record.fullName]];
  if (record.studentCode) rows.push(["Student code", record.studentCode]);
  if (record.levelName) rows.push(["Level", record.levelName]);
  if (record.trackName) rows.push(["Track", record.trackName]);
  if (record.groupName) rows.push(["Group", record.groupName]);
  return (
    <View style={styles.rows}>
      <Hairline />
      {rows.map(([title, value], index) => (
        <ListRow key={title} title={title} trailingTitle={value} showDivider={index < rows.length - 1} />
      ))}
      <Hairline />
    </View>
  );
}

export type JoinScreenProps = {
  flow: JoinFlow;
  /** Discards the pending invitation (the root then shows the join options or Home). */
  onCancel: () => void;
  /** Scan or paste a different invitation; a recognised one replaces this. */
  onScan: () => void;
  onPaste: () => void;
  /** The public booking form for a first-time student (`form`). */
  onOpenBookingForm?: () => void;
  /** The enrollment screens (milestone 08). Without them, `enroll` exits safely with staff guidance. */
  enrollment?: (flow: JoinFlow) => ReactNode;
  /** Returns to global setup when the service asks for it; the invitation stays pending. */
  onContinueSetup: () => void;
  onSignOut: () => void;
  footer?: ReactNode;
};

/**
 * Signed in with a pending invitation: the preview header, then whatever the trusted resolution decided.
 * Only an explicit Connect confirms the reviewed record. Exits never offer a way around the server.
 */
export function JoinScreen({ flow, onCancel, onScan, onPaste, onOpenBookingForm, enrollment, onContinueSetup, onSignOut, footer }: JoinScreenProps) {
  const state = useModel(flow);
  const { phase, busy, error, notice } = state;
  const locked = busy || state.pendingConfirmation;
  const preview = readyPreview(state.preview);
  useAnnounce(error);
  useAnnounce(notice);

  if (phase === "enroll" && enrollment) return <>{enrollment(flow)}</>;

  const replace = (
    <View style={styles.replace}>
      <Button label="Scan another" variant="ghost" size="sm" leadingIcon="qr-code" onPress={onScan} disabled={locked} />
      <Button label="Paste link" variant="ghost" size="sm" leadingIcon="link-01" onPress={onPaste} disabled={locked} />
    </View>
  );
  const scaffold = (children: ReactNode, actions?: ReactNode) => (
    <AuthScaffold
      leading={<AuthWordmark />}
      trailing={<HeroClose label="Cancel invitation" onPress={onCancel} disabled={locked} />}
      {...heroArtwork(preview)}
      actions={actions}
    >
      <InvitationHeading preview={preview} loading={state.preview.status === "loading"} name={state.academyName} />
      {phase === "review" && state.preview.status === "failed" ? (
        <InlineFeedback tone="warning" title={JOIN_MESSAGES.previewFailed} actionLabel="Try again" onAction={() => flow.retry()} />
      ) : null}
      {notice ? <InlineFeedback tone="info" title={notice} /> : null}
      {children}
      {footer}
    </AuthScaffold>
  );

  switch (phase) {
    case "resolving":
    case "connected":
      return scaffold(<LoadingState label="Checking your invitation" />);
    case "failed":
      return scaffold(
        <InlineFeedback tone="danger" title={error ?? JOIN_MESSAGES.resolveFailed} />,
        <>
          <Button label="Try again" fullWidth onPress={() => flow.retry()} />
          {replace}
        </>,
      );
    case "blocked":
      return scaffold(
        <InlineFeedback tone="warning" title={error ?? JOIN_MESSAGES.studentRequired} />,
        <Button label="Sign out" fullWidth onPress={onSignOut} />,
      );
    case "setup":
      return scaffold(
        <InlineFeedback tone="info" title={JOIN_MESSAGES.setupRequired} />,
        <Button label="Continue setup" fullWidth onPress={onContinueSetup} />,
      );
    case "review": {
      const record = state.state?.result === "existing" ? state.state.student : null;
      if (state.disputed) {
        return scaffold(
          <InlineFeedback tone="warning" title={JOIN_MESSAGES.notMe} />,
          <>
            <Button label="Done" fullWidth onPress={onCancel} />
            <Button label="Back" variant="ghost" fullWidth onPress={() => flow.dispute(false)} />
          </>,
        );
      }
      return scaffold(
        <>
          <Text variant="section">Is this you?</Text>
          {record ? <RecordRows record={record} /> : null}
          {error ? <InlineFeedback tone="danger" title={error} /> : null}
        </>,
        <>
          <Button label={error ? "Try again" : "Connect"} fullWidth loading={busy} onPress={() => void flow.confirm()} />
          {state.pendingConfirmation && !busy ? (
            <Button label="Sign out" variant="ghost" fullWidth onPress={onSignOut} />
          ) : (
            <Button label="This isn't me" variant="ghost" fullWidth disabled={locked} onPress={() => flow.dispute(true)} />
          )}
        </>,
      );
    }
    case "enroll":
      return scaffold(
        <InlineFeedback tone="warning" title={JOIN_MESSAGES.enrollUnavailable} />,
        <>
          <Button label="Done" fullWidth onPress={onCancel} />
          {replace}
        </>,
      );
    case "exit": {
      const exit = state.exit;
      if (!exit) return scaffold(null);
      const form = exit.result === "form" && onOpenBookingForm;
      return scaffold(
        <InlineFeedback tone={exit.result === "invalid" ? "danger" : "warning"} title={exitMessage(exit)} />,
        <>
          {form ? <Button label="Open booking form" fullWidth onPress={onOpenBookingForm} /> : null}
          <Button label="Done" variant={form ? "ghost" : "primary"} fullWidth onPress={onCancel} />
          {replace}
        </>,
      );
    }
  }
}

/** Scan QR code (emphasised) and Paste invite link. */
export function JoinChoices({ onScan, onPaste }: { onScan: () => void; onPaste: () => void }) {
  return (
    <View style={styles.choices}>
      <JoinChoice icon="qr-code" label="Scan QR code" emphasised onPress={onScan} />
      <JoinChoice icon="link-01" label="Paste invite link" onPress={onPaste} />
    </View>
  );
}

function JoinChoice({ icon, label, emphasised = false, onPress }: { icon: IconName; label: string; emphasised?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const foreground = emphasised ? colors.primary : colors.foreground;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.choice,
        {
          backgroundColor: emphasised ? colors.primaryTint : colors.surfaceMuted,
          borderColor: emphasised ? colors.primary : colors.border,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      <Icon name={icon} size={24} color={foreground} />
      <Text variant="bodyStrong" style={[styles.choiceLabel, { color: foreground }]}>
        {label}
      </Text>
      <Icon name="chevron-right" size={18} color={colors.mutedForeground} />
    </Pressable>
  );
}

/** An intake outcome shown on the join screens (an invalid or unsupported link). */
function IntakeNotice({ message }: { message: string | null }) {
  useAnnounce(message);
  return message ? <InlineFeedback tone="danger" title={message} /> : null;
}

/** Setup complete, no academy and no invitation: Scan QR code, Paste invite link or Skip for now. */
export function JoinOptionsScreen({
  onScan,
  onPaste,
  onSkip,
  onSignOut,
  notice,
  footer,
}: {
  onScan: () => void;
  onPaste: () => void;
  onSkip: () => void;
  onSignOut: () => void;
  notice?: string | null;
  footer?: ReactNode;
}) {
  return (
    <AuthScaffold
      leading={<AuthWordmark />}
      trailing={<AuthHeroAction label="Sign out" onPress={onSignOut} />}
      actions={<Button label="Skip for now" variant="ghost" fullWidth onPress={onSkip} />}
    >
      <Text variant="display" accessibilityRole="header">
        Join an academy
      </Text>
      <IntakeNotice message={notice ?? null} />
      <JoinChoices onScan={onScan} onPaste={onPaste} />
      {footer}
    </AuthScaffold>
  );
}

/**
 * The minimal landing for an account with no academy (after Skip for now): no tabs, ID, academy filter or
 * search; the first-academy actions and sign-out remain. Home arrives in a later phase.
 */
export function EmptyLanding({
  onScan,
  onPaste,
  onSignOut,
  notice,
  footer,
  now = new Date(),
}: {
  onScan: () => void;
  onPaste: () => void;
  onSignOut: () => void;
  notice?: string | null;
  footer?: ReactNode;
  now?: Date;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const date = now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  return (
    <View style={[styles.landing, { backgroundColor: colors.background, paddingTop: insets.top + SPACING.sm, paddingBottom: insets.bottom + SPACING.lg }]}>
      <View style={styles.landingHeader}>
        <Text variant="title">Edra</Text>
        <Button label="Sign out" variant="ghost" size="sm" onPress={onSignOut} />
      </View>
      <Text variant="caption" tone="muted">
        {date}
      </Text>
      <View style={styles.landingBody}>
        <ArtworkBanner artwork="languages/open-book" variant="tile" style={styles.landingArt} accessibilityLabel="" />
        <Text variant="section" accessibilityRole="header" style={styles.center}>
          Join your first academy
        </Text>
        <IntakeNotice message={notice ?? null} />
        <JoinChoices onScan={onScan} onPaste={onPaste} />
      </View>
      {footer}
    </View>
  );
}

/**
 * The server acknowledged the connection. A static acknowledgement until the welcome transition and Home
 * (milestone 08 and Phase 3) replace it through `JoiningRoot`'s `welcome` handoff.
 */
export function JoinedScreen({ joined, onContinue, footer }: { joined: JoinedAcademy; onContinue: () => void; footer?: ReactNode }) {
  return (
    <AuthScaffold
      leading={<AuthWordmark />}
      artwork={joined.academy.icon}
      actions={<Button label="Continue" fullWidth onPress={onContinue} />}
    >
      <View style={styles.heading}>
        <Text variant="label" tone="primary" style={styles.center}>
          {joined.alreadyConnected ? "Already connected" : "You’re connected"}
        </Text>
        <Text variant="display" accessibilityRole="header" style={styles.center}>
          {joined.academy.name}
        </Text>
      </View>
      {footer}
    </AuthScaffold>
  );
}

/**
 * Paste an invitation link. The text is only parsed (never fetched or opened); an Edra invitation on the
 * configured origin or the app scheme replaces the pending invitation.
 */
export function PasteInvitationSheet({ visible, onClose, accept }: { visible: boolean; onClose: () => void; accept: (text: string) => Promise<AcceptResult> }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!visible) {
      setText("");
      setError(null);
      setBusy(false);
    }
  }, [visible]);
  useAnnounce(error);

  const submit = async () => {
    if (busy) return;
    if (!text.trim()) return setError(JOIN_MESSAGES.linkRequired);
    setBusy(true);
    const result = await accept(text);
    setBusy(false);
    if (result === "accepted") onClose();
    else setError(acceptMessage(result));
  };

  return (
    <Sheet
      visible={visible}
      title="Paste invite link"
      onClose={onClose}
      dismissDisabled={busy}
      footer={<Button label="Continue" fullWidth loading={busy} onPress={() => void submit()} />}
    >
      <TextField
        label="Invite link"
        value={text}
        onChangeText={(value) => {
          setText(value);
          setError(null);
        }}
        error={error ?? undefined}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        keyboardType="url"
        textContentType="URL"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
        leadingIcon="link-01"
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  heading: { alignItems: "center", gap: SPACING.xs },
  center: { textAlign: "center" },
  year: { flexDirection: "row", alignItems: "center", gap: SPACING.xs },
  close: {
    width: LAYOUT.minTapTarget,
    height: LAYOUT.minTapTarget,
    borderRadius: LAYOUT.minTapTarget / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  rows: { marginHorizontal: -(LAYOUT.screenInset + SPACING.xs) },
  replace: { flexDirection: "row", justifyContent: "center", gap: SPACING.xs, flexWrap: "wrap" },
  choices: { gap: SPACING.sm },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    minHeight: 58,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  choiceLabel: { flex: 1 },
  landing: { flex: 1, paddingHorizontal: LAYOUT.screenInset + SPACING.xs, gap: SPACING.xs },
  landingHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: LAYOUT.minTapTarget },
  landingBody: { flex: 1, justifyContent: "center", gap: SPACING.lg, width: "100%", maxWidth: 480, alignSelf: "center" },
  landingArt: { width: 200, alignSelf: "center", borderRadius: RADII.xl },
});
