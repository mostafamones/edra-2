import { useRef, type ReactNode } from "react";
import { StyleSheet, type TextInputInstance } from "react-native";

import { egyptianPhonePrefix, formatEgyptianPhone } from "../../auth/phone.ts";
import { Button, InlineFeedback, SPACING, Text, TextField } from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { AuthBackButton, AuthScaffold } from "../auth/AuthScaffold.tsx";
import { CodeField } from "./CodeField.tsx";
import { announce, useAnnounce, useHardwareBack, useNow } from "./hooks.ts";
import type { RecoveryFlow, RecoveryFocus } from "./recoveryFlow.ts";

export type RecoveryScreenProps = {
  flow: RecoveryFlow;
  focused: boolean;
  onClose: () => void;
  footer?: ReactNode;
};

/** Forgotten-password recovery: number, recovery code, new password. Composes `RecoveryFlow`. */
export function RecoveryScreen({ flow, focused, onClose, footer }: RecoveryScreenProps) {
  const state = useModel(flow);
  const refs = {
    phone: useRef<TextInputInstance>(null),
    code: useRef<TextInputInstance>(null),
    password: useRef<TextInputInstance>(null),
    confirm: useRef<TextInputInstance>(null),
  };
  const now = useNow(state.step === "code" && focused);

  const back = () => {
    if (!flow.back()) onClose();
  };
  useHardwareBack(() => flow.back(), onClose);

  const focus = (target: RecoveryFocus) => {
    if (!target) return;
    refs[target].current?.focus();
    const errors = { phone: flow.phoneError, code: flow.codeError, password: flow.passwordError, confirm: flow.confirmError };
    announce(errors[target]);
  };
  useAnnounce(state.formError);
  useAnnounce(state.notice);

  const { step, busy, formError, notice, verifyingPhone } = state;
  const wait = state.resendAt !== null && now < state.resendAt ? Math.ceil((state.resendAt - now) / 1000) : 0;
  const requestCode = () => void flow.requestCode().then(focus);
  const verify = () => void flow.verifyCode().then(focus);
  const submitPassword = () => void flow.submitPassword().then(focus);

  return (
    <AuthScaffold compact leading={<AuthBackButton onPress={back} />}>
      {step === "phone" || step === "done" ? (
        <>
          <Text variant="display">Reset password</Text>
          <TextField
            inputRef={refs.phone}
            label="Mobile number"
            prefixText={egyptianPhonePrefix(state.phone)}
            value={state.phone}
            onChangeText={(value) => flow.setPhone(value)}
            error={state.phoneError ?? undefined}
            disabled={busy}
            keyboardType="phone-pad"
            textContentType="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={20}
            returnKeyType="go"
            onSubmitEditing={requestCode}
          />
          {formError ? <InlineFeedback tone="danger" title={formError} /> : null}
          <Button label="Send code" fullWidth loading={busy} onPress={requestCode} style={styles.submit} />
        </>
      ) : null}

      {step === "code" ? (
        <>
          <Text variant="display">Recovery code</Text>
          {verifyingPhone ? (
            <Text variant="body" tone="muted" style={styles.phone}>
              {formatEgyptianPhone(verifyingPhone)}
            </Text>
          ) : null}
          <CodeField
            inputRef={refs.code}
            value={state.code}
            onChangeText={(value) => flow.setCode(value)}
            onComplete={verify}
            error={state.codeError}
            disabled={busy}
            accessibilityLabel="Recovery code"
          />
          {formError ? <InlineFeedback tone="danger" title={formError} /> : null}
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
      ) : null}

      {step === "password" ? (
        <>
          <Text variant="display">New password</Text>
          <TextField
            inputRef={refs.password}
            label="New password"
            leadingIcon="lock-password"
            passwordToggle
            value={state.password}
            onChangeText={(value) => flow.setPassword(value)}
            error={state.passwordError ?? undefined}
            disabled={busy || state.passwordLocked}
            textContentType="newPassword"
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => refs.confirm.current?.focus()}
          />
          <TextField
            inputRef={refs.confirm}
            label="Confirm new password"
            leadingIcon="lock-password"
            passwordToggle
            value={state.confirmPassword}
            onChangeText={(value) => flow.setConfirmPassword(value)}
            error={state.confirmError ?? undefined}
            disabled={busy || state.passwordLocked}
            textContentType="newPassword"
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={submitPassword}
          />
          {formError ? <InlineFeedback tone="danger" title={formError} /> : null}
          <Button
            label={state.passwordLocked ? "Try again" : "Update password"}
            fullWidth
            loading={busy}
            onPress={submitPassword}
            style={styles.submit}
          />
        </>
      ) : null}
      {footer}
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  phone: { marginTop: -SPACING.sm, fontVariant: ["tabular-nums"] },
  submit: { marginTop: SPACING.xs },
  center: { alignSelf: "center" },
});
