import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet } from "react-native";

import { Button } from "../design/index.ts";
import { SignInScreen } from "../features/auth/SignInScreen.tsx";
import { SignedInScreen } from "../features/auth/SignedInScreen.tsx";
import { rootContent } from "../features/auth/rootContent.ts";
import { SignInForm } from "../features/auth/signInForm.ts";
import { useModel, useServices } from "../services.tsx";
import { BootstrapScreen } from "./BootstrapScreen.tsx";

/**
 * The production entry. Shows session restoration, sign-in or the signed-in landing from the session state.
 * The pending invitation stays in secure storage throughout; sign-in and sign-out never clear it.
 */
export function RootScreen({ onOpenDeveloperHub }: { onOpenDeveloperHub?: () => void }) {
  const { session } = useServices();
  const { state, signingIn } = useModel(session);
  const developerMenu = onOpenDeveloperHub ? (
    <Button label="Developer menu" variant="ghost" size="sm" onPress={onOpenDeveloperHub} style={styles.developer} />
  ) : null;

  switch (rootContent(state, signingIn)) {
    case "signIn":
      return <SessionSignIn footer={developerMenu} />;
    case "signedIn":
      return <SignedInScreen onSignOut={() => void session.signOut()} footer={developerMenu} />;
    case "status":
      return <BootstrapScreen onOpenDeveloperHub={onOpenDeveloperHub} />;
  }
}

/** A fresh form per signed-out visit, so nothing typed for an earlier account survives a sign-out. */
function SessionSignIn({ footer }: { footer: ReactNode }) {
  const { session } = useServices();
  const [form] = useState(() => new SignInForm((phone, password) => session.signIn(phone, password)));
  useEffect(() => {
    form.activate();
    return () => form.dispose();
  }, [form]);
  return <SignInScreen form={form} footer={footer} />;
}

const styles = StyleSheet.create({
  developer: { alignSelf: "center" },
});
