import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { useIsFocused } from "@react-navigation/native";

import { useModel } from "../../services.tsx";
import { CreateAccountFlow, type CreateAccountDependencies, type CreateAccountOutcome } from "./createAccountFlow.ts";
import { CreateAccountScreen } from "./CreateAccountScreen.tsx";
import type { AuthHandoff } from "./handoff.ts";
import { RecoveryFlow, type RecoveryDependencies } from "./recoveryFlow.ts";
import { RecoveryScreen } from "./RecoveryScreen.tsx";

/** The part of the stack navigation a flow host uses. */
export type FlowNavigation = Readonly<{
  setOptions: (options: { gestureEnabled: boolean }) => void;
}>;

type HostProps = {
  handoff: AuthHandoff;
  navigation: FlowNavigation;
  /** Close the route. `signedIn`: the new account is current, return to the root. */
  onExit: (signedIn: boolean) => void;
  footer?: ReactNode;
};

/**
 * Owns one `CreateAccountFlow` per route visit: created on mount (continuing a number handed over by
 * sign-in), disposed on unmount so its claim and password are dropped however the route closes. The iOS
 * back swipe works only on the form; later steps step back through the flow's own back button.
 */
export function CreateAccountHost({
  deps,
  handoff,
  navigation,
  onExit,
  footer,
}: HostProps & { deps: Omit<CreateAccountDependencies, "initialPhone"> }) {
  const focused = useIsFocused();
  const [flow] = useState(() => new CreateAccountFlow({ ...deps, initialPhone: handoff.takeCreateAccount()?.phone }));
  const { step, outcome } = useModel(flow);
  useEffect(() => () => flow.dispose(), [flow]);
  useLayoutEffect(() => navigation.setOptions({ gestureEnabled: step === "form" }), [navigation, step]);
  useEffect(() => {
    if (!outcome) return;
    leaveCreateAccount(outcome, handoff);
    onExit(outcome.kind === "signedIn");
    // Only a new outcome leaves.
  }, [outcome]); // eslint-disable-line react-hooks/exhaustive-deps

  return <CreateAccountScreen flow={flow} focused={focused} onClose={() => onExit(false)} footer={footer} />;
}

function leaveCreateAccount(outcome: CreateAccountOutcome, handoff: AuthHandoff): void {
  if (outcome.kind !== "signIn" || !outcome.phone) return;
  handoff.offerSignIn({ phone: outcome.phone, notice: outcome.notice ? { message: outcome.notice, warning: false } : null });
}

/** Owns one `RecoveryFlow` per route visit; disposing it withdraws an unused grant. */
export function RecoveryHost({
  deps,
  handoff,
  navigation,
  onExit,
  footer,
}: HostProps & { deps: Omit<RecoveryDependencies, "initialPhone"> }) {
  const focused = useIsFocused();
  const [flow] = useState(() => new RecoveryFlow({ ...deps }));
  const { step, outcome } = useModel(flow);
  useEffect(() => () => flow.dispose(), [flow]);
  useLayoutEffect(() => navigation.setOptions({ gestureEnabled: step === "phone" }), [navigation, step]);
  useEffect(() => {
    if (!outcome) return;
    handoff.offerSignIn({ phone: outcome.phone, notice: { message: outcome.notice, warning: outcome.warning } });
    onExit(false);
  }, [outcome]); // eslint-disable-line react-hooks/exhaustive-deps

  return <RecoveryScreen flow={flow} focused={focused} onClose={() => onExit(false)} footer={footer} />;
}
