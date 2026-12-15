import { useEffect, useState, type ReactNode } from "react";
import { Share, StyleSheet } from "react-native";

import { normalizeEgyptianPhone } from "../auth/phone.ts";
import { Button } from "../design/index.ts";
import { SignInScreen } from "../features/auth/SignInScreen.tsx";
import { SignedInScreen } from "../features/auth/SignedInScreen.tsx";
import { rootContent } from "../features/auth/rootContent.ts";
import { SignInForm } from "../features/auth/signInForm.ts";
import type { AuthHandoff } from "../features/registration/handoff.ts";
import { SetupHost } from "../features/setup/SetupHost.tsx";
import { useModel, useServices } from "../services.tsx";
import { BootstrapScreen } from "./BootstrapScreen.tsx";

export type AccountFlowLinks = Readonly<{
  onCreateAccount: () => void;
  onForgotPassword: () => void;
}>;

/**
 * The production entry. Shows session restoration, sign-in, or for a signed-in account student setup
 * routed by the trusted setup status (after every sign-in and every restore), then the signed-in landing.
 * The pending invitation stays in secure storage throughout; sign-in, setup and sign-out never clear it.
 * `flows` opens account creation and recovery; pass it only when a registration service is bound.
 */
export function RootScreen({ onOpenDeveloperHub, flows }: { onOpenDeveloperHub?: () => void; flows?: AccountFlowLinks }) {
  const { session, authHandoff, setup } = useServices();
  const { state, signingIn, scope } = useModel(session);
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
    case "signedIn": {
      const signOut = () => void session.signOut();
      // Milestone 07 renders `postSetupDestination(next, links.pending !== null)` here (joining or Home).
      const landing = () => <SignedInScreen onSignOut={signOut} footer={developerMenu} />;
      if (!setup || !scope) return landing();
      return <SetupHost service={setup} scope={scope} share={shareLink} onSignOut={signOut} complete={landing} footer={developerMenu} />;
    }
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

/** The system share sheet (including Copy) for a parent's WhatsApp link. */
export async function shareLink(link: string): Promise<void> {
  await Share.share({ message: link });
}

const styles = StyleSheet.create({
  developer: { alignSelf: "center" },
});
