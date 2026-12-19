import { useLayoutEffect, useState } from "react";

import { Button, useTheme } from "../design/index.ts";
import { CreateAccountHost, RecoveryHost } from "../features/registration/FlowHosts.tsx";
import { AuthHandoff } from "../features/registration/handoff.ts";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { PreviewRegistrationService } from "./previewRegistration.ts";

/**
 * Development-only state shared by the sign-in, account creation and recovery previews: a deterministic
 * synthetic service and a hand-off separate from the production one. Nothing reaches a backend or the
 * session store.
 */
export const previewRegistration = new PreviewRegistrationService();
export const previewHandoff = new AuthHandoff();

export function AppearanceToggle() {
  const { scheme, setPreference } = useTheme();
  return (
    <Button
      label={scheme === "dark" ? "Light" : "Dark"}
      variant="ghost"
      accessibilityLabel={`Switch to ${scheme === "dark" ? "light" : "dark"} appearance`}
      onPress={() => setPreference(scheme === "dark" ? "light" : "dark")}
    />
  );
}

/** The production creation flow over the preview service. Success returns to the sign-in preview. */
export function DevCreateAccount({ navigation }: RootScreenProps<"DevCreateAccount">) {
  useLayoutEffect(() => navigation.setOptions({ headerShown: false }), [navigation]);
  const [deps] = useState(() => ({
    service: previewRegistration,
    openLink: previewRegistration.open,
    signIn: async (phone: string) => {
      previewHandoff.offerSignIn({ phone, notice: { message: "Account created and signed in (preview)", warning: false } });
      return { ok: true } as const;
    },
  }));
  return (
    <CreateAccountHost
      deps={deps}
      handoff={previewHandoff}
      navigation={navigation}
      onExit={() => navigation.goBack()}
      footer={
        <>
          <Button label="Expire link (preview)" variant="ghost" onPress={() => previewRegistration.expireAll()} />
          <AppearanceToggle />
        </>
      }
    />
  );
}

export function DevRecoverPassword({ navigation }: RootScreenProps<"DevRecoverPassword">) {
  useLayoutEffect(() => navigation.setOptions({ headerShown: false }), [navigation]);
  const [deps] = useState(() => ({ service: previewRegistration }));
  return (
    <RecoveryHost
      deps={deps}
      handoff={previewHandoff}
      navigation={navigation}
      onExit={() => navigation.goBack()}
      footer={<AppearanceToggle />}
    />
  );
}
