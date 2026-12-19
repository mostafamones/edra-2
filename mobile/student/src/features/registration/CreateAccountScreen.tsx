import { useEffect, useRef, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View, type TextInputInstance } from "react-native";

import { egyptianPhonePrefix, formatEgyptianPhone } from "../../auth/phone.ts";
import { Button, InlineFeedback, LAYOUT, SPACING, Text, TextField, useTheme } from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { AuthBackButton, AuthScaffold } from "../auth/AuthScaffold.tsx";
import { CodeField } from "./CodeField.tsx";
import type { CreateAccountFlow, CreateAccountFocus } from "./createAccountFlow.ts";
import { announce, countdown, useAnnounce, useAppActive, useHardwareBack, useNow } from "./hooks.ts";
import { REGISTRATION_MESSAGES } from "./validation.ts";

export type CreateAccountScreenProps = {
  flow: CreateAccountFlow;
  /** Whether this screen is the focused route; checks pause when it isn't. */
  focused: boolean;
  /** Leave the flow (back from the form, or Sign in). */
  onClose: () => void;
  footer?: ReactNode;
};

/**
 * Account creation: names, number and password, then the number's verification (WhatsApp message or the
 * six-digit code fallback), then sign-in. The view composes `CreateAccountFlow`, which owns the service,
 * the challenge and every secret.
 */
export function CreateAccountScreen({ flow, focused, onClose, footer }: CreateAccountScreenProps) {
  const state = useModel(flow);
  const appActive = useAppActive();
  const refs = {
    firstName: useRef<TextInputInstance>(null),
    lastName: useRef<TextInputInstance>(null),
    phone: useRef<TextInputInstance>(null),
    password: useRef<TextInputInstance>(null),
    code: useRef<TextInputInstance>(null),
  };

  // Returning from WhatsApp (or to this screen) checks at once; backgrounded or covered, checks stop.
  useEffect(() => {
    flow.setActive(focused && appActive);
  }, [flow, focused, appActive]);
  useEffect(() => () => flow.setActive(false), [flow]);

  const back = () => {
    if (!flow.back()) onClose();
  };
  useHardwareBack(() => flow.back(), onClose);

  const focus = (target: CreateAccountFocus) => {
    if (!target) return;
    refs[target].current?.focus();
    const errors = {
      firstName: flow.firstNameError,
      lastName: flow.lastNameError,
      phone: flow.phoneError,
      password: flow.passwordError,
      code: flow.codeError,
    };
    announce(errors[target]);
  };

  useAnnounce(state.formError);
  useAnnounce(state.notice);
  useAnnounce(state.offline ? REGISTRATION_MESSAGES.checkingOffline : null);

  const timed = state.step === "whatsapp" || state.step === "code";
  const now = useNow(timed && focused);

  const content = (() => {
    switch (state.step) {
      case "form":
      case "done":
        return <AccountForm flow={flow} refs={refs} focus={focus} onSignIn={() => flow.signInInstead()} />;
      case "whatsapp":
        return <WhatsAppStep flow={flow} now={now} />;
      case "code":
        return <CodeStep flow={flow} now={now} codeRef={refs.code} focus={focus} />;
      case "password":
        return <PasswordStep flow={flow} passwordRef={refs.password} focus={focus} />;
      case "finishing":
        return (
          <>
            <Text variant="display">Verify your number</Text>
            <Status label="Signing in…" />
          </>
        );
    }
  })();

  return (
    <AuthScaffold compact leading={<AuthBackButton onPress={back} disabled={state.step === "finishing"} />}>
      {content}
      {footer}
    </AuthScaffold>
  );
}

type Refs = Record<Exclude<CreateAccountFocus, null>, React.RefObject<TextInputInstance | null>>;

function AccountForm({
  flow,
  refs,
  focus,
  onSignIn,
}: {
  flow: CreateAccountFlow;
  refs: Refs;
  focus: (target: CreateAccountFocus) => void;
  onSignIn: () => void;
}) {
  const { firstName, lastName, phone, password, busy, formError, signInSuggested } = flow;
  const submit = () => void flow.submit().then(focus);
  return (
    <>
      <Text variant="display">Create account</Text>
      <View style={styles.names}>
        <TextField
          inputRef={refs.firstName}
          label="First name"
          value={firstName}
          onChangeText={(value) => flow.setFirstName(value)}
          error={flow.firstNameError ?? undefined}
          disabled={busy}
          textContentType="givenName"
          autoComplete="name-given"
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => refs.lastName.current?.focus()}
          containerStyle={styles.name}
        />
        <TextField
          inputRef={refs.lastName}
          label="Last name"
          value={lastName}
          onChangeText={(value) => flow.setLastName(value)}
          error={flow.lastNameError ?? undefined}
          disabled={busy}
          textContentType="familyName"
          autoComplete="name-family"
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => refs.phone.current?.focus()}
          containerStyle={styles.name}
        />
      </View>
      <TextField
        inputRef={refs.phone}
        label="Mobile number"
        prefixText={egyptianPhonePrefix(phone)}
        value={phone}
        onChangeText={(value) => flow.setPhone(value)}
        error={flow.phoneError ?? undefined}
        disabled={busy}
        keyboardType="phone-pad"
        textContentType="username"
        autoComplete="username-new"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={20}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => refs.password.current?.focus()}
      />
      <TextField
        inputRef={refs.password}
        label="Password"
        leadingIcon="lock-password"
        passwordToggle
        value={password}
        onChangeText={(value) => flow.setPassword(value)}
        error={flow.passwordError ?? undefined}
        disabled={busy}
        textContentType="newPassword"
        autoComplete="new-password"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      {formError ? (
        <InlineFeedback
          tone={signInSuggested ? "warning" : "danger"}
          title={formError}
          actionLabel={signInSuggested ? "Sign in" : undefined}
          onAction={signInSuggested ? onSignIn : undefined}
        />
      ) : null}
      <Button label="Continue" fullWidth loading={busy} onPress={submit} style={styles.submit} />
      <View style={styles.linkRow}>
        <Text variant="body" tone="muted">
          Already have an account?
        </Text>
        <Pressable onPress={onSignIn} disabled={busy} accessibilityRole="link" hitSlop={8}>
          <Text variant="bodyStrong" tone="primary">
            Sign in
          </Text>
        </Pressable>
      </View>
    </>
  );
}

function WhatsAppStep({ flow, now }: { flow: CreateAccountFlow; now: number }) {
  const { whatsapp, formError, offline, verifyingPhone, expiresAt, retryAt, busy } = flow;
  const waitForLink = retryAt !== null && now < retryAt ? countdown(retryAt - now) : null;
  return (
    <>
      <Text variant="display">Verify your number</Text>
      {verifyingPhone ? (
        <Text variant="body" tone="muted" style={styles.phone}>
          {formatEgyptianPhone(verifyingPhone)}
        </Text>
      ) : null}

      {whatsapp === "waiting" ? (
        <>
          <Button label="Open WhatsApp" fullWidth onPress={() => void flow.openWhatsApp()} />
          {offline ? (
            <InlineFeedback tone="warning" title={REGISTRATION_MESSAGES.checkingOffline} />
          ) : (
            <Status
              label="Waiting for your message…"
              detail={expiresAt !== null && now < expiresAt ? `Expires in ${countdown(expiresAt - now)}` : undefined}
            />
          )}
          {formError ? <InlineFeedback tone="danger" title={formError} /> : null}
        </>
      ) : null}

      {whatsapp === "verified" ? <Status label="Number verified. Creating your account…" /> : null}

      {whatsapp === "retry" ? (
        <>
          {formError ? <InlineFeedback tone="danger" title={formError} /> : null}
          <Button label="Try again" fullWidth loading={busy} onPress={() => void flow.retry()} />
        </>
      ) : null}

      {whatsapp === "restart" ? (
        <>
          {formError ? <InlineFeedback tone="danger" title={formError} /> : null}
          <Button
            label={waitForLink ? `New link in ${waitForLink}` : "Create a new link"}
            fullWidth
            loading={busy}
            disabled={waitForLink !== null}
            onPress={() => void flow.newLink()}
          />
        </>
      ) : null}

      {whatsapp === "signInInstead" ? (
        <>
          {formError ? <InlineFeedback tone="warning" title={formError} /> : null}
          <Button label="Sign in" fullWidth onPress={() => flow.signInInstead()} />
        </>
      ) : null}

      {whatsapp === "blocked" ? (
        <>
          {formError ? <InlineFeedback tone="danger" title={formError} /> : null}
          <Button label="Back" variant="outline" fullWidth onPress={() => flow.back()} />
        </>
      ) : null}
    </>
  );
}

function CodeStep({
  flow,
  now,
  codeRef,
  focus,
}: {
  flow: CreateAccountFlow;
  now: number;
  codeRef: React.RefObject<TextInputInstance | null>;
  focus: (target: CreateAccountFocus) => void;
}) {
  const { code, codeError, formError, notice, busy, verifyingPhone, resendAt, signInSuggested } = flow;
  const verify = () => void flow.verifyCode().then(focus);
  const wait = resendAt !== null && now < resendAt ? Math.ceil((resendAt - now) / 1000) : 0;
  return (
    <>
      <Text variant="display">Verify your number</Text>
      {verifyingPhone ? (
        <Text variant="body" tone="muted" style={styles.phone}>
          {formatEgyptianPhone(verifyingPhone)}
        </Text>
      ) : null}
      <CodeField
        inputRef={codeRef}
        value={code}
        onChangeText={(value) => flow.setCode(value)}
        onComplete={verify}
        error={codeError}
        disabled={busy}
      />
      {formError ? (
        <InlineFeedback
          tone="danger"
          title={formError}
          actionLabel={signInSuggested ? "Sign in" : undefined}
          onAction={signInSuggested ? () => flow.signInInstead() : undefined}
        />
      ) : null}
      {notice ? <InlineFeedback tone="success" title={notice} /> : null}
      <Button label="Verify code" fullWidth loading={busy} onPress={verify} />
      <Button
        label={wait > 0 ? `Resend in ${wait}s` : "Resend code"}
        variant="ghost"
        disabled={busy || wait > 0}
        onPress={() => void flow.resendCode()}
        style={styles.center}
      />
    </>
  );
}

function PasswordStep({
  flow,
  passwordRef,
  focus,
}: {
  flow: CreateAccountFlow;
  passwordRef: React.RefObject<TextInputInstance | null>;
  focus: (target: CreateAccountFocus) => void;
}) {
  const { password, passwordError, busy, verifyingPhone } = flow;
  const submit = () => void flow.submitPassword().then(focus);
  return (
    <>
      <Text variant="display">Choose a password</Text>
      {verifyingPhone ? (
        <Text variant="body" tone="muted" style={styles.phone}>
          {formatEgyptianPhone(verifyingPhone)}
        </Text>
      ) : null}
      <TextField
        inputRef={passwordRef}
        label="Password"
        leadingIcon="lock-password"
        passwordToggle
        value={password}
        onChangeText={(value) => flow.setPassword(value)}
        error={passwordError ?? undefined}
        disabled={busy}
        textContentType="newPassword"
        autoComplete="new-password"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <Button label="Create account" fullWidth loading={busy} onPress={submit} />
    </>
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
  names: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.sm },
  name: { flexGrow: 1, flexBasis: 140 },
  phone: { marginTop: -SPACING.sm, fontVariant: ["tabular-nums"] },
  submit: { marginTop: SPACING.xs },
  center: { alignSelf: "center" },
  status: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, minHeight: LAYOUT.minTapTarget },
  statusText: { flex: 1, gap: 2 },
  linkRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    columnGap: SPACING.xxs,
    minHeight: LAYOUT.minTapTarget,
  },
});
