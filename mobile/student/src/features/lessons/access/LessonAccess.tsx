import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";

import type { LessonAccessService } from "../../../api/lessonAccess.ts";
import type { Clock } from "../../../core/clock.ts";
import type { AccountScope } from "../../../core/scope.ts";
import {
  Button,
  Hairline,
  Icon,
  InlineFeedback,
  LAYOUT,
  ListRow,
  RADII,
  SPACING,
  Sheet,
  Text,
  TextField,
  useTheme,
  type IconName,
  type StatusTone,
} from "../../../design/index.ts";
import { useHour12 } from "../../../services.tsx";
import { LessonAccessFlow, type LessonAccessCallbacks } from "./accessFlow.ts";
import { accessTime, COUPON_MAX_LENGTH, type LessonAccessInput, type LessonPrerequisite } from "./accessModel.ts";
import { ACCESS_MESSAGES, extensionTerms, extensionUsedMessage, grantedMessage, prerequisiteLabel, revokedMessage } from "./messages.ts";

export type LessonAccessProps = Readonly<{
  /** The lesson page's latest lesson answer, mapped to the access facts. */
  input: LessonAccessInput;
  service: LessonAccessService;
  /** The signed-in account; nothing commits after it ends. */
  scope: AccountScope;
  /** Read the lesson again after a receipt; `grant.expiresAt` is authoritative. */
  onGranted?: LessonAccessCallbacks["onGranted"];
  /** Read the lesson again (an unconfirmed outcome, a contradicting answer or a lost lesson/academy). */
  onReread?: LessonAccessCallbacks["onReread"];
  /** Opens a required lesson or assessment; rows have no press action when absent. */
  onOpenPrerequisite?: (item: LessonPrerequisite) => void;
  clock?: Clock;
}>;

/**
 * Lesson access status and actions for the lesson page: the expiry and the 48-hour extension confirmation,
 * the spent extension, coupon redemption, unmet prerequisites, a never-granted lock and revoked access.
 * Renders nothing while access is active, the lesson is upcoming or the academy can't learn (the page shows
 * the academy state). Key the component by account, academy and lesson.
 */
export function LessonAccess({ input, service, scope, onGranted, onReread, onOpenPrerequisite, clock }: LessonAccessProps) {
  const flow = useLessonAccessFlow({ input, service, scope, clock, callbacks: { onGranted, onReread } });
  return <LessonAccessPanel flow={flow} onOpenPrerequisite={onOpenPrerequisite} />;
}

/**
 * One flow per mounted page. `input` updates it after each reread; callbacks always reach the latest props.
 * The flow is disposed on unmount, superseding any request still in flight.
 */
export function useLessonAccessFlow({
  input,
  service,
  scope,
  clock,
  callbacks,
}: Readonly<{ input: LessonAccessInput; service: LessonAccessService; scope: AccountScope; clock?: Clock; callbacks?: LessonAccessCallbacks }>): LessonAccessFlow {
  const latest = useRef(callbacks);
  latest.current = callbacks;
  const [flow] = useState(
    () =>
      new LessonAccessFlow({
        service,
        scope,
        input,
        clock,
        callbacks: {
          onGranted: (grant, action) => latest.current?.onGranted?.(grant, action),
          onReread: (cause) => latest.current?.onReread?.(cause),
        },
      }),
  );
  useEffect(() => () => flow.dispose(), [flow]);
  useLayoutEffect(() => flow.update(input), [flow, input]);
  useSyncExternalStore(flow.subscribe, () => flow.version);
  return flow;
}

export type LessonAccessPanelProps = Readonly<{
  flow: LessonAccessFlow;
  onOpenPrerequisite?: (item: LessonPrerequisite) => void;
}>;

/** The presentation of a `LessonAccessFlow`, for pages that own the flow themselves. */
export function LessonAccessPanel({ flow, onOpenPrerequisite }: LessonAccessPanelProps) {
  useSyncExternalStore(flow.subscribe, () => flow.version);
  const hour12 = useHour12();
  const { offer, input, granted } = flow;
  if (granted) {
    return <InlineFeedback tone="success" title={grantedMessage(accessTime(granted.expiresAt, "short", undefined, hour12))} />;
  }

  const coupon = flow.canOpen("coupon") ? (
    <>
      <Button label={ACCESS_MESSAGES.redeem} variant="secondary" fullWidth onPress={() => flow.openCoupon()} />
      <CouponSheet flow={flow} />
    </>
  ) : null;

  switch (offer.kind) {
    case "none":
    case "academy":
      return null;
    case "revoked":
      return (
        <View style={styles.stack}>
          <AccessStatus tone="danger" icon="alert-circle" title={ACCESS_MESSAGES.revoked} detail={revokedMessage(input.academyName)} />
          {coupon}
        </View>
      );
    case "locked":
      return <AccessStatus tone="neutral" icon="lock-password" title={ACCESS_MESSAGES.locked} />;
    case "extension_used":
      return (
        <View style={styles.stack}>
          <ExpiredStatus expiredAt={offer.expiredAt} />
          <Note icon="calendar-03" message={extensionUsedMessage(input.academyName)} />
          {coupon}
        </View>
      );
    case "prerequisites":
      return (
        <View style={styles.stack}>
          {offer.expiredAt !== null || input.state === "expired" ? (
            <ExpiredStatus expiredAt={offer.expiredAt} />
          ) : (
            <AccessStatus tone="neutral" icon="lock-password" title={ACCESS_MESSAGES.locked} />
          )}
          <Prerequisites items={offer.missing} onOpen={onOpenPrerequisite} />
        </View>
      );
    case "extension":
      return (
        <View style={styles.stack}>
          <ExpiredStatus expiredAt={offer.expiredAt} />
          {flow.canOpen("extension") ? (
            <Button label={ACCESS_MESSAGES.extend} leadingIcon="calendar-03" variant="secondary" fullWidth onPress={() => flow.openExtension()} />
          ) : null}
          {coupon}
          <ExtensionSheet flow={flow} />
        </View>
      );
    case "coupon":
      return (
        <View style={styles.stack}>
          <AccessStatus tone="neutral" icon="lock-password" title={ACCESS_MESSAGES.locked} />
          {coupon}
        </View>
      );
  }
}

/** The confirmation: lesson, terms and the resulting end time before anything is spent. */
export function ExtensionSheet({ flow }: Readonly<{ flow: LessonAccessFlow }>) {
  useSyncExternalStore(flow.subscribe, () => flow.version);
  const { colors } = useTheme();
  const hour12 = useHour12();
  const submitting = flow.phase === "submitting";
  const unconfirmed = flow.phase === "unconfirmed";
  return (
    <Sheet
      visible={flow.sheet === "extension"}
      title={ACCESS_MESSAGES.extensionTitle}
      onClose={() => flow.closeSheet()}
      dismissDisabled={submitting}
      footer={
        <View style={styles.footer}>
          <Button
            label={unconfirmed ? ACCESS_MESSAGES.retry : ACCESS_MESSAGES.useExtension}
            fullWidth
            loading={submitting}
            disabled={flow.waiting}
            onPress={() => void flow.submit()}
          />
          <Button label={ACCESS_MESSAGES.cancel} variant="ghost" fullWidth disabled={submitting} onPress={() => flow.closeSheet()} />
        </View>
      }
    >
      <View style={styles.sheetBody}>
        <View style={styles.terms}>
          <Text variant="bodyStrong">{flow.input.title}</Text>
          <Text variant="body" tone="muted">
            {extensionTerms(flow.input.academyName, flow.input.yearLabel)}
          </Text>
        </View>
        {flow.extensionEndsAt ? (
          <View style={styles.untilRow} accessible accessibilityLabel={`${ACCESS_MESSAGES.extensionUntil} ${accessTime(flow.extensionEndsAt, "long", undefined, hour12)}`}>
            <Text variant="body" tone="muted">
              {ACCESS_MESSAGES.extensionUntil}
            </Text>
            <Text variant="bodyStrong" style={{ color: colors.foreground }}>
              {accessTime(flow.extensionEndsAt, "short", undefined, hour12)}
            </Text>
          </View>
        ) : null}
        {flow.error ? <InlineFeedback tone={unconfirmed ? "warning" : "danger"} title={flow.error} /> : null}
      </View>
    </Sheet>
  );
}

/** Code entry. An unconfirmed code stays locked so Try again replays exactly the same redemption. */
export function CouponSheet({ flow }: Readonly<{ flow: LessonAccessFlow }>) {
  useSyncExternalStore(flow.subscribe, () => flow.version);
  const submitting = flow.phase === "submitting";
  const unconfirmed = flow.phase === "unconfirmed";
  const couponType = flow.input.couponType;
  return (
    <Sheet
      visible={flow.sheet === "coupon"}
      title={ACCESS_MESSAGES.redeemTitle}
      onClose={() => flow.closeSheet()}
      dismissDisabled={submitting}
      footer={
        <View style={styles.footer}>
          <Button
            label={unconfirmed ? ACCESS_MESSAGES.retry : ACCESS_MESSAGES.redeemAction}
            fullWidth
            loading={submitting}
            disabled={flow.waiting}
            onPress={() => void flow.submit()}
          />
          <Button label={ACCESS_MESSAGES.cancel} variant="ghost" fullWidth disabled={submitting} onPress={() => flow.closeSheet()} />
        </View>
      }
    >
      <View style={styles.sheetBody}>
        <Text variant="bodyStrong">{flow.input.title}</Text>
        <TextField
          label={couponType ? `${couponType} coupon code` : "Coupon code"}
          value={flow.couponDraft}
          onChangeText={(text) => flow.setCouponDraft(text)}
          error={flow.fieldError ?? undefined}
          disabled={submitting || unconfirmed}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          spellCheck={false}
          maxLength={COUPON_MAX_LENGTH}
          returnKeyType="done"
          onSubmitEditing={() => void flow.submit()}
        />
        {flow.error ? <InlineFeedback tone={unconfirmed ? "warning" : "danger"} title={flow.error} /> : null}
      </View>
    </Sheet>
  );
}

function ExpiredStatus({ expiredAt }: Readonly<{ expiredAt: string | null }>) {
  const hour12 = useHour12();
  return <AccessStatus tone="warning" icon="clock-01" title={ACCESS_MESSAGES.expired} detail={expiredAt ? accessTime(expiredAt, "long", undefined, hour12) : undefined} />;
}

/** Icon tile, title and a fact line; the state is always named in text, never colour alone. */
function AccessStatus({ tone, icon, title, detail }: Readonly<{ tone: StatusTone; icon: IconName; title: string; detail?: string }>) {
  const { colors } = useTheme();
  const palette = colors.status[tone];
  return (
    <View style={styles.status} accessible accessibilityRole="text" accessibilityLabel={detail ? `${title}, ${detail}` : title}>
      <View style={[styles.statusTile, { backgroundColor: palette.background, borderColor: palette.border }]}>
        <Icon name={icon} size={20} color={palette.foreground} />
      </View>
      <View style={styles.statusBody}>
        <Text variant="bodyStrong">{title}</Text>
        {detail ? (
          <Text variant="caption" tone="muted">
            {detail}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function Note({ icon, message }: Readonly<{ icon: IconName; message: string }>) {
  const { colors } = useTheme();
  return (
    <View style={[styles.note, { backgroundColor: colors.surfaceMuted }]} accessible accessibilityRole="text" accessibilityLabel={message}>
      <Icon name={icon} size={20} color={colors.mutedForeground} />
      <Text variant="body" tone="muted" style={styles.noteText}>
        {message}
      </Text>
    </View>
  );
}

function Prerequisites({ items, onOpen }: Readonly<{ items: readonly LessonPrerequisite[]; onOpen?: (item: LessonPrerequisite) => void }>) {
  if (!items.length) return null;
  return (
    <View>
      <Text variant="label" tone="muted" style={styles.sectionLabel} accessibilityRole="header">
        {ACCESS_MESSAGES.prerequisites}
      </Text>
      <Hairline />
      {items.map((item, index) => {
        const label = prerequisiteLabel(item);
        return (
          <ListRow
            key={`${item.kind}:${item.lessonId}:${item.assessmentId ?? ""}`}
            title={label.title}
            subtitle={label.subtitle ?? undefined}
            leadingIcon={item.kind === "access" ? "book-open-01" : "file-edit"}
            showChevron={Boolean(onOpen)}
            showDivider={index < items.length - 1}
            onPress={onOpen ? () => onOpen(item) : undefined}
          />
        );
      })}
      <Hairline />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: SPACING.md },
  status: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, minHeight: LAYOUT.minTapTarget },
  statusTile: { width: 40, height: 40, borderRadius: RADII.sm, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  statusBody: { flex: 1, gap: 2 },
  note: { flexDirection: "row", alignItems: "flex-start", gap: SPACING.sm, padding: SPACING.md, borderRadius: RADII.md },
  noteText: { flex: 1 },
  sectionLabel: { paddingBottom: SPACING.xs },
  sheetBody: { gap: SPACING.md },
  terms: { gap: SPACING.xs },
  untilRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: SPACING.md },
  footer: { gap: SPACING.xs },
});
