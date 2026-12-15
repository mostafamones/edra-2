import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { ActivityIndicator, BackHandler, StyleSheet, View, type TextInputInstance } from "react-native";

import type { ParentMethod } from "../../api/studentSetup.ts";
import { egyptianPhonePrefix, formatEgyptianPhone } from "../../auth/phone.ts";
import { Button, Icon, InlineFeedback, LAYOUT, LoadingState, SPACING, Text, TextField, useTheme, type IconName } from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { AuthHeroAction, AuthScaffold, AuthWordmark } from "../auth/AuthScaffold.tsx";
import { CodeField } from "../registration/CodeField.tsx";
import { announce, countdown, useAnnounce, useAppActive, useNow } from "../registration/hooks.ts";
import { LevelChoices, StageControl } from "./LevelPicker.tsx";
import { SETUP_MESSAGES } from "./messages.ts";
import { levelsByStage, type SetupFocus, type StudentSetupFlow } from "./setupFlow.ts";

export type SetupScreenProps = {
  flow: StudentSetupFlow;
  /** Whether this screen is the focused route; link checks pause when it isn't. */
  focused: boolean;
  onSignOut: () => void;
  footer?: ReactNode;
};

/**
 * Student setup: the parent contact (WhatsApp link shared with the parent, or the code fallback), then the
 * school level. The view composes `StudentSetupFlow`, which owns the service, the challenge and the polling.
 */
export function SetupScreen({ flow, focused, onSignOut, footer }: SetupScreenProps) {
  const state = useModel(flow);
  const appActive = useAppActive();
  const refs = { phone: useRef<TextInputInstance>(null), code: useRef<TextInputInstance>(null) };

  useEffect(() => {
    flow.setActive(focused && appActive);
  }, [flow, focused, appActive]);
  useEffect(() => () => flow.setActive(false), [flow]);

  // Android back steps out of a challenge first; otherwise the system handles it.
  useEffect(() => {
    if (!focused) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => flow.back());
    return () => subscription.remove();
  }, [flow, focused]);

  const focus = (target: SetupFocus) => {
    if (target === "phone" || target === "code") refs[target].current?.focus();
    announce(target === "phone" ? flow.phoneError : target === "code" ? flow.codeError : target === "level" ? flow.levelError : null);
  };

  useAnnounce(state.formError);
  useAnnounce(state.notice);
  useAnnounce(state.offline ? SETUP_MESSAGES.checkingOffline : null);

  const timed = state.phase === "parent" && state.parentStep !== "phone";
  const now = useNow(timed && focused);
  const signOut = <AuthHeroAction label="Sign out" onPress={onSignOut} />;

  const scaffold = (children: ReactNode, actions?: ReactNode) => (
    <AuthScaffold compact leading={<AuthWordmark />} trailing={signOut} actions={actions}>
      {children}
      {footer}
    </AuthScaffold>
  );

  switch (state.phase) {
    case "loading":
    case "complete":
      return scaffold(<LoadingState label="Loading account setup" style={styles.loading} />);
    case "failed":
      return scaffold(
        <>
          <Text variant="display">Account setup</Text>
          <InlineFeedback tone="danger" title={state.formError ?? SETUP_MESSAGES.loadFailed} />
        </>,
        <Button label="Try again" fullWidth onPress={() => flow.retry()} />,
      );
    case "blocked":
      return scaffold(
        <>
          <Text variant="display">Account setup</Text>
          <InlineFeedback tone="warning" title={SETUP_MESSAGES.studentRequired} />
        </>,
        <Button label="Sign out" fullWidth onPress={onSignOut} />,
      );
    case "parent":
      return <ParentStep flow={flow} now={now} refs={refs} focus={focus} scaffold={scaffold} />;
    case "level":
      return <LevelStep flow={flow} focus={focus} scaffold={scaffold} />;
  }
}

type Scaffold = (children: ReactNode, actions?: ReactNode) => ReactNode;
type Refs = { phone: RefObject<TextInputInstance | null>; code: RefObject<TextInputInstance | null> };

/** "Student setup · 1 of 2" with the step's icon. */
function StepLabel({ icon, step }: { icon: IconName; step: 1 | 2 }) {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityLabel={`Student setup, step ${step} of 2`} style={styles.stepLabel}>
      <Icon name={icon} size={18} color={colors.mutedForeground} />
      <Text variant="label" tone="muted">
        Student setup · {step} of 2
      </Text>
    </View>
  );
}

function ParentStep({
  flow,
  now,
  refs,
  focus,
  scaffold,
}: {
  flow: StudentSetupFlow;
  now: number;
  refs: Refs;
  focus: (target: SetupFocus) => void;
  scaffold: Scaffold;
}) {
  const { parentStep, busy, formError, notice } = flow;
  const header = (
    <>
      <StepLabel icon="user-circle" step={1} />
      <Text variant="display" accessibilityRole="header">
        Add a parent’s contact
      </Text>
    </>
  );
  const feedback = (
    <>
      {formError ? <InlineFeedback tone="danger" title={formError} /> : null}
      {notice ? <InlineFeedback tone="success" title={notice} /> : null}
    </>
  );

  if (parentStep === "phone") {
    const primary: ParentMethod = flow.canUseLink ? "whatsapp_link" : "code";
    const submit = (method: ParentMethod = primary) => void flow.submitPhone(method).then(focus);
    return scaffold(
      <>
        {header}
        <TextField
          inputRef={refs.phone}
          label="Parent’s mobile number"
          prefixText={egyptianPhonePrefix(flow.parentPhone)}
          value={flow.parentPhone}
          onChangeText={(value) => flow.setParentPhone(value)}
          error={flow.phoneError ?? undefined}
          disabled={busy}
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          autoCorrect={false}
          maxLength={20}
          returnKeyType="go"
          onSubmitEditing={() => submit()}
        />
        {feedback}
      </>,
      <>
        <Button
          label={primary === "whatsapp_link" ? "Share WhatsApp link" : "Send WhatsApp code"}
          fullWidth
          loading={busy}
          onPress={() => submit()}
        />
        {flow.canUseLink && flow.canUseCode ? (
          <Button label="Send a code instead" variant="ghost" fullWidth disabled={busy} onPress={() => submit("code")} />
        ) : null}
      </>,
    );
  }

  const phone = flow.link?.phone ?? flow.codeChallenge?.phone ?? null;
  const number = phone ? (
    <Text variant="body" tone="muted" style={styles.phone}>
      {formatEgyptianPhone(phone)}
    </Text>
  ) : null;
  const change = <Button label="Change number" variant="ghost" fullWidth disabled={busy} onPress={() => void flow.changeNumber().then(focus)} />;

  if (parentStep === "link") {
    const link = flow.link;
    const waiting = flow.linkState === "waiting";
    const expires = link?.expiresAt ?? null;
    const retryAt = link?.retryAt ?? null;
    const wait = retryAt !== null && now < retryAt ? countdown(retryAt - now) : null;
    return scaffold(
      <>
        {header}
        {number}
        {waiting ? (
          flow.offline ? (
            <InlineFeedback tone="warning" title={SETUP_MESSAGES.checkingOffline} />
          ) : (
            <Status
              label="Waiting for your parent’s message…"
              detail={expires !== null && now < expires ? `Expires in ${countdown(expires - now)}` : undefined}
            />
          )
        ) : null}
        {feedback}
      </>,
      <>
        {waiting && link?.link ? (
          <Button label="Share link" fullWidth disabled={busy} onPress={() => void flow.shareLink()} />
        ) : (
          <Button
            label={wait ? `New link in ${wait}` : "Create a new link"}
            fullWidth
            loading={busy}
            disabled={wait !== null}
            onPress={() => void flow.newLink()}
          />
        )}
        {change}
      </>,
    );
  }

  const resend = flow.resendAt !== null && now < flow.resendAt ? Math.ceil((flow.resendAt - now) / 1000) : 0;
  const verify = () => void flow.verifyCode().then(focus);
  return scaffold(
    <>
      {header}
      {number}
      {flow.codeEnded ? null : (
        <CodeField
          inputRef={refs.code}
          value={flow.code}
          onChangeText={(value) => flow.setCode(value)}
          onComplete={verify}
          error={flow.codeError}
          disabled={busy}
          accessibilityLabel="Parent’s verification code"
        />
      )}
      {feedback}
    </>,
    <>
      {flow.codeEnded ? (
        <Button
          label={resend > 0 ? `Send a new code in ${resend}s` : "Send a new code"}
          fullWidth
          loading={busy}
          disabled={resend > 0}
          onPress={() => void flow.resendCode().then(focus)}
        />
      ) : (
        <>
          <Button label="Verify code" fullWidth loading={busy} onPress={verify} />
          <Button
            label={resend > 0 ? `Resend in ${resend}s` : "Resend code"}
            variant="ghost"
            fullWidth
            disabled={busy || resend > 0}
            onPress={() => void flow.resendCode().then(focus)}
          />
        </>
      )}
      {change}
    </>,
  );
}

function LevelStep({ flow, focus, scaffold }: { flow: StudentSetupFlow; focus: (target: SetupFocus) => void; scaffold: Scaffold }) {
  const groups = levelsByStage(flow.status?.levels ?? []);
  const current = groups.find((group) => group.stage === flow.stage) ?? groups[0];
  return scaffold(
    <>
      <StepLabel icon="school-01" step={2} />
      <Text variant="display" accessibilityRole="header">
        Choose your level
      </Text>
      {groups.length > 1 ? (
        <StageControl
          stages={groups.map((group) => group.stage)}
          value={current?.stage ?? null}
          onChange={(stage) => flow.selectStage(stage)}
          disabled={flow.busy}
        />
      ) : null}
      {current ? (
        <LevelChoices
          stage={current.stage}
          levels={current.levels}
          value={flow.levelId}
          onChange={(level) => flow.selectLevel(level)}
          error={flow.levelError}
          disabled={flow.busy}
        />
      ) : (
        <InlineFeedback tone="danger" title={SETUP_MESSAGES.unavailable} />
      )}
      {flow.formError ? <InlineFeedback tone="danger" title={flow.formError} /> : null}
    </>,
    <Button
      label={flow.formError ? "Try again" : "Finish setup"}
      fullWidth
      loading={flow.busy}
      disabled={!current}
      onPress={() => void flow.finish().then(focus)}
    />,
  );
}

/** A progress line with an optional secondary line, read as one status. */
function Status({ label, detail }: { label: string; detail?: string }) {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityRole="text" accessibilityLiveRegion="polite" style={styles.status}>
      <ActivityIndicator color={colors.mutedForeground} />
      <View style={styles.statusText}>
        <Text variant="bodyMedium">{label}</Text>
        {detail ? (
          <Text variant="caption" tone="muted">
            {detail}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: SPACING.xxl },
  stepLabel: { flexDirection: "row", alignItems: "center", gap: SPACING.xs, marginBottom: -SPACING.xs },
  phone: { marginTop: -SPACING.sm, fontVariant: ["tabular-nums"] },
  status: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, minHeight: LAYOUT.minTapTarget },
  statusText: { flex: 1, gap: 2 },
});
