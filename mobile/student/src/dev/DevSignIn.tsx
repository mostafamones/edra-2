import { useEffect, useLayoutEffect, useState } from "react";

import type { SignInResult } from "../auth/session.ts";
import { Button, InlineFeedback, useTheme } from "../design/index.ts";
import { SignInScreen } from "../features/auth/SignInScreen.tsx";
import { SignInForm } from "../features/auth/signInForm.ts";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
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
    default:
      return { ok: false, failure: "invalidCredentials" };
  }
}

/**
 * Development-only sign-in preview: the production screen over a local outcome table, with an appearance
 * switch in the header. It never stores a session.
 */
export function DevSignIn({ navigation }: RootScreenProps<"DevSignIn">) {
  const { scheme, setPreference } = useTheme();
  const [succeeded, setSucceeded] = useState(false);
  const [form] = useState(
    () =>
      new SignInForm(async (phone, password) => {
        setSucceeded(false);
        const result = await previewSignIn(phone, password);
        if (result.ok) setSucceeded(true);
        return result;
      }),
  );
  useEffect(() => {
    form.activate();
    return () => form.dispose();
  }, [form]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTransparent: true,
      headerTitle: "",
      headerTintColor: "#FFFFFF",
      headerRight: () => (
        <Button
          label={scheme === "dark" ? "Light" : "Dark"}
          variant="ghost"
          size="sm"
          accessibilityLabel={`Switch to ${scheme === "dark" ? "light" : "dark"} appearance`}
          onPress={() => setPreference(scheme === "dark" ? "light" : "dark")}
        />
      ),
    });
  }, [navigation, scheme, setPreference]);

  return (
    <SignInScreen
      form={form}
      footer={succeeded ? <InlineFeedback tone="success" title="Signed in (preview)" /> : null}
    />
  );
}
