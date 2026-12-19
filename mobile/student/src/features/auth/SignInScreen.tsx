import { useEffect, useRef, type ReactNode } from "react";
import { AccessibilityInfo, Platform, Pressable, StyleSheet, View, type TextInputInstance } from "react-native";

import { egyptianPhonePrefix } from "../../auth/phone.ts";
import { Button, InlineFeedback, LAYOUT, SPACING, Text, TextField } from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { AuthScaffold, AuthWordmark } from "./AuthScaffold.tsx";
import type { SignInFocus, SignInForm } from "./signInForm.ts";

export type SignInScreenProps = {
  form: SignInForm;
  /**
   * Account creation and password recovery (milestone 05). Their links render only when a flow is passed,
   * so the screen never shows an action that leads nowhere.
   */
  onCreateAccount?: () => void;
  onForgotPassword?: () => void;
  /**
   * Continue an unfinished signup after sign-in reports the number unverified. Without it the status is
   * still shown, with no action.
   */
  onVerifyNumber?: (phone: string) => void;
  /** Extra content below the form (the development menu button). */
  footer?: ReactNode;
};

/**
 * Egyptian mobile number and password sign-in. The view only composes `SignInForm`; the session
 * controller owns the auth authority, so a successful sign-in replaces this screen with the account.
 */
export function SignInScreen({ form, onCreateAccount, onForgotPassword, onVerifyNumber, footer }: SignInScreenProps) {
  const { phone, password, phoneError, passwordError, formError, verificationRequired, notice, submitting } = useModel(form);
  const phoneRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  // iOS has no live regions: announce a form-level failure explicitly. Android uses the alert's live region.
  useEffect(() => {
    if (formError && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(formError);
  }, [formError]);
  useEffect(() => {
    if (notice && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(notice.message);
  }, [notice]);

  const focus = (target: SignInFocus) => {
    if (target === "phone") phoneRef.current?.focus();
    else if (target === "password") passwordRef.current?.focus();
    const error = target === "phone" ? form.phoneError : target === "password" ? form.passwordError : null;
    if (Platform.OS === "ios" && error) AccessibilityInfo.announceForAccessibility(error);
  };
  const submit = () => void form.submit().then(focus);

  return (
    <AuthScaffold leading={<AuthWordmark />}>
      <Text variant="display" style={styles.heading}>
        Welcome back
      </Text>

      {notice ? <InlineFeedback tone={notice.warning ? "warning" : "success"} title={notice.message} /> : null}

      <TextField
        inputRef={phoneRef}
        label="Mobile number"
        prefixText={egyptianPhonePrefix(phone)}
        value={phone}
        onChangeText={(value) => form.setPhone(value)}
        error={phoneError ?? undefined}
        disabled={submitting}
        keyboardType="phone-pad"
        textContentType="username"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={20}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />

      <View style={styles.passwordGroup}>
        <TextField
          inputRef={passwordRef}
          label="Password"
          leadingIcon="lock-password"
          passwordToggle
          value={password}
          onChangeText={(value) => form.setPassword(value)}
          error={passwordError ?? undefined}
          disabled={submitting}
          textContentType="password"
          autoComplete="current-password"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        {onForgotPassword ? (
          <Pressable
            onPress={onForgotPassword}
            disabled={submitting}
            accessibilityRole="link"
            hitSlop={8}
            style={styles.forgot}
          >
            <Text variant="label" tone="primary">
              Forgot password?
            </Text>
          </Pressable>
        ) : null}
      </View>

      {formError ? (
        <InlineFeedback
          tone={verificationRequired ? "warning" : "danger"}
          title={formError}
          actionLabel={verificationRequired && onVerifyNumber ? "Verify number" : undefined}
          onAction={verificationRequired && onVerifyNumber ? () => onVerifyNumber(phone) : undefined}
        />
      ) : null}

      <Button label="Sign in" fullWidth loading={submitting} onPress={submit} style={styles.submit} />

      {onCreateAccount ? (
        <View style={styles.createRow}>
          <Text variant="body" tone="muted">
            New to Edra?
          </Text>
          <Pressable onPress={onCreateAccount} disabled={submitting} accessibilityRole="link" hitSlop={8}>
            <Text variant="bodyStrong" tone="primary">
              Create account
            </Text>
          </Pressable>
        </View>
      ) : null}

      {footer}
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  heading: { marginBottom: SPACING.xxs },
  passwordGroup: { gap: SPACING.sm },
  forgot: { alignSelf: "flex-end", minHeight: LAYOUT.minTapTarget, justifyContent: "center" },
  submit: { marginTop: SPACING.xs },
  createRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    columnGap: SPACING.xxs,
    minHeight: LAYOUT.minTapTarget,
  },
});
