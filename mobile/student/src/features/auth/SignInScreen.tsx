import { useEffect, useRef, type ReactNode } from "react";
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type TextInputInstance,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { egyptianPhonePrefix } from "../../auth/phone.ts";
import {
  ArtworkBanner,
  Button,
  InlineFeedback,
  LAYOUT,
  SPACING,
  Text,
  TextField,
  resolveArtwork,
  useTheme,
} from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import type { SignInFocus, SignInForm } from "./signInForm.ts";

const HERO_ARTWORK = "languages/open-book";
const HERO_PALETTE = resolveArtwork(HERO_ARTWORK).palette;
const MAX_FORM_WIDTH = 480;

export type SignInScreenProps = {
  form: SignInForm;
  /**
   * Account creation and password recovery (milestone 05). Their links render only when a flow is passed,
   * so the screen never shows an action that leads nowhere.
   */
  onCreateAccount?: () => void;
  onForgotPassword?: () => void;
  /** Extra content below the form (the development menu button). */
  footer?: ReactNode;
};

/**
 * Egyptian mobile number and password sign-in. The view only composes `SignInForm`; the session
 * controller owns the auth authority, so a successful sign-in replaces this screen with the account.
 */
export function SignInScreen({ form, onCreateAccount, onForgotPassword, footer }: SignInScreenProps) {
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { phone, password, phoneError, passwordError, formError, submitting } = useModel(form);
  const phoneRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  // iOS has no live regions: announce a form-level failure explicitly. Android uses the alert's live region.
  useEffect(() => {
    if (formError && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(formError);
  }, [formError]);

  const focus = (target: SignInFocus) => {
    if (target === "phone") phoneRef.current?.focus();
    else if (target === "password") passwordRef.current?.focus();
    const error = target === "phone" ? form.phoneError : target === "password" ? form.passwordError : null;
    if (Platform.OS === "ios" && error) AccessibilityInfo.announceForAccessibility(error);
  };
  const submit = () => void form.submit().then(focus);

  const heroHeight = Math.round(Math.min(300, Math.max(200, height * 0.3)));

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {/* The hero is always the dark artwork gradient, so the status bar content stays light over it. */}
      <StatusBar style="light" />
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "android" ? "padding" : undefined}>
        <ScrollView
          contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + SPACING.xl }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          automaticallyAdjustKeyboardInsets
          contentInsetAdjustmentBehavior="never"
          showsVerticalScrollIndicator={false}
        >
          <View
            style={{ paddingTop: insets.top, backgroundColor: HERO_PALETTE.bgFrom }}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <ArtworkBanner artwork={HERO_ARTWORK} variant="tile" style={[styles.hero, { height: heroHeight }]} />
            {scheme === "dark" ? (
              <LinearGradient
                pointerEvents="none"
                colors={["transparent", colors.background]}
                style={styles.heroFade}
              />
            ) : null}
          </View>
          <Text
            variant="title"
            tone="onBanner"
            style={[styles.wordmark, { top: insets.top + SPACING.sm }]}
            accessibilityRole="text"
          >
            Edra
          </Text>

          <View style={styles.form}>
            <Text variant="display" style={styles.heading}>
              Welcome back
            </Text>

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

            {formError ? <InlineFeedback tone="danger" title={formError} /> : null}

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
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flexGrow: 1 },
  hero: { aspectRatio: undefined, borderRadius: 0 },
  heroFade: { position: "absolute", left: 0, right: 0, bottom: 0, height: "35%" },
  wordmark: { position: "absolute", left: LAYOUT.screenInset + SPACING.xs },
  form: {
    width: "100%",
    maxWidth: MAX_FORM_WIDTH,
    alignSelf: "center",
    paddingHorizontal: LAYOUT.screenInset + SPACING.xs,
    paddingTop: SPACING.lg,
    gap: SPACING.lg,
  },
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
