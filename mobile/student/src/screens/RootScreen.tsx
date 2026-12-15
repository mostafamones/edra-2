import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet } from "react-native";

import { normalizeEgyptianPhone } from "../auth/phone.ts";
import { Button } from "../design/index.ts";
import { SignInScreen } from "../features/auth/SignInScreen.tsx";
import { SignedInScreen } from "../features/auth/SignedInScreen.tsx";
import { rootContent } from "../features/auth/rootContent.ts";
import { SignInForm } from "../features/auth/signInForm.ts";
import type { AuthHandoff } from "../features/registration/handoff.ts";
import { useModel, useServices } from "../services.tsx";
import { BootstrapScreen } from "./BootstrapScreen.tsx";

export type AccountFlowLinks = Readonly<{
  onCreateAccount: () => void;
  onForgotPassword: () => void;
}>;

/**
 * The production entry. Shows session restoration, sign-in or the signed-in landing from the session state.
 * The pending invitation stays in secure storage throughout; sign-in and sign-out never clear it.
 * `flows` opens account creation and recovery; pass it only when a registration service is bound.
 */
export function RootScreen({ onOpenDeveloperHub, flows }: { onOpenDeveloperHub?: () => void; flows?: AccountFlowLinks }) {
  const { session, authHandoff } = useServices();
  const { state, signingIn } = useModel(session);
  const developerMenu = onOpenDeveloperHub ? (
    <Button label="Developer menu" variant="ghost" size="sm" onPress={onOpenDeveloperHub} style={styles.developer} />
  ) : null;

  switch (rootContent(state, signingIn)) {
    case "signIn":
      return (
        <SessionSignIn
          footer={developerMenu}
          handoff={authHandoff}
          flows={flows}
          submit={(phone, password) => session.signIn(phone, password)}
        />
      );
    case "signedIn":
      return <SignedInScreen onSignOut={() => void session.signOut()} footer={developerMenu} />;
    case "status":
      return <BootstrapScreen onOpenDeveloperHub={onOpenDeveloperHub} />;
  }
}

/**
 * A fresh form per signed-out visit, so nothing typed for an earlier account survives a sign-out. Applies
 * the phone and notice a creation or recovery flow hands back. Shared with the development preview.
 */
export function SessionSignIn({
  footer,
  handoff,
  flows,
  submit,
}: {
  footer: ReactNode;
  handoff: AuthHandoff;
  flows?: AccountFlowLinks;
  submit: ConstructorParameters<typeof SignInForm>[0];
}) {
  const [form] = useState(() => new SignInForm(submit));
  const { version } = useModel(handoff);
  useEffect(() => {
    form.activate();
    return () => {
      form.dispose();
      handoff.clear();
    };
  }, [form, handoff]);
  useEffect(() => {
    const prefill = handoff.takeSignIn();
    if (prefill) form.prefill(prefill.phone, prefill.notice);
  }, [form, handoff, version]);

  const verifyNumber = flows
    ? (phone: string) => {
        handoff.offerCreateAccount({ phone: normalizeEgyptianPhone(phone) ?? phone });
        flows.onCreateAccount();
      }
    : undefined;

  return (
    <SignInScreen
      form={form}
      footer={footer}
      onCreateAccount={flows?.onCreateAccount}
      onForgotPassword={flows?.onForgotPassword}
      onVerifyNumber={verifyNumber}
    />
  );
}

const styles = StyleSheet.create({
  developer: { alignSelf: "center" },
});
