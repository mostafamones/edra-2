import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { JoinGroup } from "../../api/invitations.ts";
import { Button, Icon, InlineFeedback, RADII, SPACING, Text, useTheme } from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { AuthBackButton, AuthScaffold, AuthWordmark } from "../auth/AuthScaffold.tsx";
import { useAnnounce } from "../registration/hooks.ts";
import { capacityLabel, isAvailable, programsOf, scheduleLabel } from "./enrollment.ts";
import { HeroClose, heroArtwork } from "./JoiningScreens.tsx";
import type { JoinFlow } from "./joinFlow.ts";
import { academicYear, ENROLL_MESSAGES, JOIN_MESSAGES } from "./messages.ts";

export type EnrollmentScreenProps = {
  flow: JoinFlow;
  /** Discards the pending invitation. */
  onCancel: () => void;
  onSignOut: () => void;
  footer?: ReactNode;
};

/**
 * New or returning participation (`enroll`). The account level is fixed and only shown. A track is asked
 * for only when the level has several; then a compatible group with its schedule and capacity, or no group
 * where permitted. Join sends the reviewed confirmation with the choice; there is no further review step.
 * After a full group or changed choices the fresh offer replaces this one in place, keeping the level and
 * whatever still holds of the track and group.
 */
export function EnrollmentScreen({ flow, onCancel, onSignOut, footer }: EnrollmentScreenProps) {
  useModel(flow);
  const draft = useModel(flow.draft);
  const offer = flow.enrollment;
  const working = flow.busy || flow.refreshing;
  const locked = working || flow.pendingEnrollment;
  const notice = draft.notice ?? flow.notice;
  useAnnounce(flow.error);
  useAnnounce(notice);
  if (!offer) return null;

  const preview = flow.preview.status === "ready" ? flow.preview.preview : null;
  const programs = programsOf(offer);
  const program = draft.program;
  const levelName = programs[0]?.levelName ?? null;
  const subtitle = [levelName, draft.step === "group" ? program?.trackName : null].filter(Boolean).join(" · ");
  const choice = draft.choice;
  const sameAsSent = Boolean(flow.error && choice && flow.lastChoice?.trackId === choice.trackId && flow.lastChoice.groupId === choice.groupId);
  const groups = program?.groups ?? [];
  const nothingOpen = programs.length === 0 || (draft.step === "group" && program !== null && !offer.groupOptional && !groups.some(isAvailable));

  let body: ReactNode;
  if (programs.length === 0) {
    body = <InlineFeedback tone="warning" title={ENROLL_MESSAGES.noProgram} />;
  } else if (draft.step === "track") {
    body = (
      <Options label="Track">
        {programs.map((item) => (
          <Option
            key={item.trackId ?? "none"}
            title={item.trackName ?? item.levelName}
            selected={draft.trackId === item.trackId}
            disabled={locked}
            onPress={() => draft.chooseTrack(item.trackId)}
            chevron
          />
        ))}
      </Options>
    );
  } else if (groups.length === 0) {
    body = offer.groupOptional ? null : <InlineFeedback tone="warning" title={ENROLL_MESSAGES.noGroup} />;
  } else {
    body = (
      <>
        <Options label="Group">
          {offer.groupOptional ? (
            <Option
              title="No group"
              selected={draft.group?.kind === "none"}
              disabled={locked}
              onPress={() => draft.chooseGroup({ kind: "none" })}
            />
          ) : null}
          {groups.map((group) => (
            <GroupOption
              key={group.id}
              group={group}
              selected={draft.group?.kind === "group" && draft.group.id === group.id}
              disabled={locked}
              onPress={() => draft.chooseGroup({ kind: "group", id: group.id })}
            />
          ))}
        </Options>
        {nothingOpen ? <InlineFeedback tone="warning" title={ENROLL_MESSAGES.noGroup} /> : null}
      </>
    );
  }

  const title = draft.step === "track" ? "Choose your track" : groups.length === 0 ? (offer.returning ? "Rejoin this academy" : "Join this academy") : "Choose your group";
  return (
    <AuthScaffold
      compact
      leading={draft.canGoBack ? <AuthBackButton onPress={() => draft.back()} disabled={locked} /> : <AuthWordmark />}
      trailing={<HeroClose label="Cancel invitation" onPress={onCancel} disabled={locked} />}
      {...heroArtwork(preview, offer.academy.icon)}
      actions={
        <>
          {draft.step === "group" && !nothingOpen ? (
            <Button
              label={sameAsSent ? "Try again" : offer.returning ? "Rejoin academy" : "Join academy"}
              fullWidth
              loading={working}
              disabled={!choice}
              onPress={() => void flow.enroll(choice)}
            />
          ) : null}
          {flow.pendingEnrollment && !working ? (
            <Button label="Sign out" variant="ghost" fullWidth onPress={onSignOut} />
          ) : (
            <Button label="Cancel" variant="ghost" fullWidth disabled={locked} onPress={onCancel} />
          )}
        </>
      }
    >
      <View style={styles.heading}>
        <Text variant="label" tone="primary">
          {offer.academy.name}
        </Text>
        {preview?.startYear ? <Text variant="caption" tone="muted">{academicYear(preview.startYear)}</Text> : null}
        {subtitle ? (
          <Text variant="caption" tone="muted">
            {subtitle}
          </Text>
        ) : null}
        <Text variant="display" accessibilityRole="header">
          {title}
        </Text>
      </View>
      {flow.preview.status === "failed" ? (
        <InlineFeedback tone="warning" title={JOIN_MESSAGES.previewFailed} actionLabel="Try again" onAction={() => flow.retry()} />
      ) : null}
      {notice ? <InlineFeedback tone="info" title={notice} /> : null}
      {body}
      {flow.error ? <InlineFeedback tone="danger" title={flow.error} /> : null}
      {footer}
    </AuthScaffold>
  );
}

function Options({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.options}>
      {children}
    </View>
  );
}

function GroupOption({ group, selected, disabled, onPress }: { group: JoinGroup; selected: boolean; disabled: boolean; onPress: () => void }) {
  const locations = [...new Set(group.slots.map((slot) => slot.location))];
  const location = locations.length === 1 ? locations[0] : null;
  const schedule = [scheduleLabel(group), location].filter(Boolean).join(" · ") || null;
  return (
    <Option
      title={group.name}
      subtitle={schedule}
      meta={capacityLabel(group)}
      selected={selected}
      disabled={disabled || !isAvailable(group)}
      onPress={onPress}
    />
  );
}

function Option({
  title,
  subtitle,
  meta,
  selected,
  disabled,
  chevron = false,
  onPress,
}: {
  title: string;
  subtitle?: string | null;
  meta?: string | null;
  selected: boolean;
  disabled: boolean;
  chevron?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const label = [title, subtitle, meta].filter(Boolean).join(", ");
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      style={({ pressed }) => [
        styles.option,
        {
          backgroundColor: selected ? colors.primaryTint : colors.surfaceMuted,
          borderColor: selected ? colors.primary : colors.border,
          opacity: disabled && !selected ? 0.55 : pressed ? 0.75 : 1,
        },
      ]}
    >
      <View style={styles.optionText}>
        <Text variant="bodyStrong">{title}</Text>
        {subtitle ? (
          <Text variant="caption" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {meta ? (
        <Text variant="caption" tone={meta === "Full" ? "muted" : "primary"}>
          {meta}
        </Text>
      ) : null}
      {chevron ? (
        <Icon name="chevron-right" size={18} color={colors.mutedForeground} />
      ) : selected ? (
        <Icon name="checkmark-circle-02" size={24} color={colors.primary} />
      ) : (
        <View style={[styles.radio, { borderColor: colors.mutedForeground }]} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { gap: SPACING.xxs },
  options: { gap: SPACING.sm },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    minHeight: 64,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.md,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  optionText: { flex: 1, gap: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, marginHorizontal: 1 },
});
