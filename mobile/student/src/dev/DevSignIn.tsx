import { useLayoutEffect, useState } from "react";

import type { SignInResult } from "../auth/session.ts";
import { Button, InlineFeedback } from "../design/index.ts";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { SessionSignIn } from "../screens/RootScreen.tsx";
import { AppearanceToggle, previewHandoff } from "./DevRegistration.tsx";
import { PREVIEW_SIGN_IN_PASSWORDS } from "./samples.ts";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Maps the preview password to an outcome; any other password is rejected as invalid credentials. */
export async function previewSignIn(_phone: string, password: string): Promise<SignInResult> {
  await delay(900);
  switch (password) {
    case PREVIEW_SIGN_IN_PASSWORDS.success:
      return { ok: true };
    case PREVIEW_SIGN_IN_PASSWORDS.network:
      return { ok: false, failure: "network" };
    case PREVIEW_SIGN_IN_PASSWORDS.rateLimited:
      return { ok: false, failure: "rateLimited" };
    case PREVIEW_SIGN_IN_PASSWORDS.other:
      return { ok: false, failure: "other" };
    case PREVIEW_SIGN_IN_PASSWORDS.unconfirmed:
      return { ok: false, failure: "phoneNotConfirmed" };
    default:
      return { ok: false, failure: "invalidCredentials" };
  }
}

/**
 * Development-only sign-in preview: the production sign-in over a local outcome table, linked to the
 * account creation and recovery previews, with an appearance switch below the form. It never stores a session.
 */
export function DevSignIn({ navigation }: RootScreenProps<"DevSignIn">) {
  const [succeeded, setSucceeded] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerShown: false,
    });
  }, [navigation]);

  return (
    <SessionSignIn
      handoff={previewHandoff}
      flows={{
        onCreateAccount: () => navigation.navigate("DevCreateAccount"),
        onForgotPassword: () => navigation.navigate("DevRecoverPassword"),
      }}
      submit={async (phone, password) => {
        setSucceeded(false);
        const result = await previewSignIn(phone, password);
        if (result.ok) setSucceeded(true);
        return result;
      }}
      footer={
        <>
          {succeeded ? <InlineFeedback tone="success" title="Signed in (preview)" /> : null}
          <AppearanceToggle />
          <Button label="Developer menu" variant="ghost" onPress={() => navigation.goBack()} />
        </>
      }
    />
  );
}
