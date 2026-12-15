import { useEffect, useState, type ReactNode } from "react";
import { Linking, Share, StyleSheet } from "react-native";

import { normalizeEgyptianPhone } from "../auth/phone.ts";
import { Button } from "../design/index.ts";
import { SignInScreen } from "../features/auth/SignInScreen.tsx";
import { SignedInScreen } from "../features/auth/SignedInScreen.tsx";
import { rootContent } from "../features/auth/rootContent.ts";
import { SignInForm } from "../features/auth/signInForm.ts";
import { SignedOutInvitation } from "../features/joining/JoiningScreens.tsx";
import { JoiningRoot } from "../features/joining/JoiningRoot.tsx";
import { InvitationPreviewModel } from "../features/joining/invitationPreviewModel.ts";
import type { AuthHandoff } from "../features/registration/handoff.ts";
import { invitationKey, type PendingInvitation } from "../links/pendingInvitation.ts";
import { SetupHost } from "../features/setup/SetupHost.tsx";
import { homeSummarySource } from "../features/home/content/feed.ts";
import type { HomeSeams } from "../features/home/seams.ts";
import { useModel, useServices, type InvitationPreviewer } from "../services.tsx";
import { BootstrapScreen } from "./BootstrapScreen.tsx";

export type AccountFlowLinks = Readonly<{
  onCreateAccount: () => void;
  onForgotPassword: () => void;
}>;

/**
 * The production entry. Shows session restoration, sign-in, or for a signed-in account student setup
 * routed by the trusted setup status (after every sign-in and every restore), then joining (docs/joining.md)
 * and Home (docs/home.md) with its content over the student Home contract. Home's navigation,
 * notifications and tab seams stay unbound until their milestones land.
 * Signed out with a pending invitation, the credential-free preview comes first, then sign-in. The pending
 * invitation stays in secure storage through sign-in, account creation, setup and sign-out; only joining
 * clears it (connected, invalid or cancelled).
 * `flows` opens account creation and recovery; pass it only when a registration service is bound.
 */
export function RootScreen({
  onOpenDeveloperHub,
  flows,
  onScanInvitation,
  onOpenStudentId,
}: {
  onOpenDeveloperHub?: () => void;
  flows?: AccountFlowLinks;
  /** Opens the QR scanner route. */
  onScanInvitation: () => void;
  /** Opens the student ID route: the selected academy, or `null` for the first available ID. */
  onOpenStudentId?: (academyId: string | null) => void;
}) {
  const { session, authHandoff, setup, links, invitations, academies, studentIds, home } = useServices();
  // Home's content and summary over the bearer student Home contract; later destinations stay unbound.
  const [homeSeams] = useState<HomeSeams | undefined>(() => (home ? { feed: home, summary: homeSummarySource(home) } : undefined));
  const { state, signingIn, scope } = useModel(session);
  const { pending } = useModel(links);
  // Remounting setup re-reads the trusted status (joining asked for setup again).
  const [setupGeneration, setSetupGeneration] = useState(0);
  const developerMenu = onOpenDeveloperHub ? (
    <Button label="Developer menu" variant="ghost" size="sm" onPress={onOpenDeveloperHub} style={styles.developer} />
  ) : null;

  switch (rootContent(state, signingIn)) {
    case "signIn": {
      const signIn = (
        <SessionSignIn
          footer={developerMenu}
          handoff={authHandoff}
          flows={flows}
          submit={(phone, password) => session.signIn(phone, password)}
        />
      );
      if (!pending || !invitations) return signIn;
      return (
        <SignedOutEntry
          key={invitationKey(pending)}
          invitation={pending}
          preview={invitations.preview}
          onScan={onScanInvitation}
          signIn={signIn}
          onCreateAccount={flows?.onCreateAccount}
          onCancel={() => void links.clearIfPending(pending)}
          footer={developerMenu}
        />
      );
    }
    case "signedIn": {
      const signOut = () => void session.signOut();
      if (!setup || !scope) return <SignedInScreen onSignOut={signOut} footer={developerMenu} />;
      return (
        <SetupHost
          key={setupGeneration}
          service={setup}
          scope={scope}
          share={shareLink}
          onSignOut={signOut}
          complete={(next) => (
            <JoiningRoot
              next={next}
              scope={scope}
              invitations={invitations}
              academies={academies}
              links={links}
              openScanner={onScanInvitation}
              openUrl={(url) => void Linking.openURL(url).catch(() => {})}
              onSignOut={signOut}
              onSetupRequired={() => setSetupGeneration((value) => value + 1)}
              home={studentIds && onOpenStudentId ? { ...homeSeams, id: { open: onOpenStudentId } } : homeSeams}
              footer={developerMenu}
            />
          )}
          footer={developerMenu}
        />
      );
    }
    case "status":
      return <BootstrapScreen onOpenDeveloperHub={onOpenDeveloperHub} />;
  }
}

/**
 * Signed out with a pending invitation: the preview with Sign in and Create account. Sign in shows the
 * ordinary form; the invitation stays pending and its preview returns after a sign-out.
 */
function SignedOutEntry({
  invitation,
  preview,
  onScan,
  signIn,
  onCreateAccount,
  onCancel,
  footer,
}: {
  invitation: PendingInvitation;
  preview: InvitationPreviewer;
  onScan: () => void;
  signIn: ReactNode;
  onCreateAccount?: () => void;
  onCancel: () => void;
  footer: ReactNode;
}) {
  const [model] = useState(() => new InvitationPreviewModel(invitation, preview));
  const [signingIn, setSigningIn] = useState(false);
  useEffect(() => {
    void model.start();
    return () => model.dispose();
  }, [model]);
  if (signingIn) return <>{signIn}</>;
  return <SignedOutInvitation model={model} onScan={onScan} onSignIn={() => setSigningIn(true)} onCreateAccount={onCreateAccount} onCancel={onCancel} footer={footer} />;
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
