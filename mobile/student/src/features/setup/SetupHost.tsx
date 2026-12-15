import { useEffect, useState, type ReactNode } from "react";
import { useIsFocused } from "@react-navigation/native";

import type { SetupService } from "../../api/studentSetup.ts";
import type { Clock } from "../../core/clock.ts";
import type { AccountScope } from "../../core/scope.ts";
import { useModel } from "../../services.tsx";
import { SetupScreen } from "./SetupScreen.tsx";
import { StudentSetupFlow } from "./setupFlow.ts";

export type SetupHostProps = {
  service: SetupService;
  /** The signed-in account. A new scope gets a new flow; nothing carries over between accounts. */
  scope: AccountScope;
  share: (link: string) => Promise<void>;
  onSignOut: () => void;
  /** What follows completed setup (`join` or `done`); the joining milestone replaces the landing here. */
  complete: (next: "join" | "done") => ReactNode;
  footer?: ReactNode;
  clock?: Clock;
};

/**
 * Owns one `StudentSetupFlow` per account scope: created when the account appears, disposed when the
 * scope changes or the host unmounts, so nothing from one account's setup reaches another.
 */
export function SetupHost(props: SetupHostProps) {
  const { scope } = props;
  return <ScopedSetup key={scopeKey(scope)} {...props} />;
}

function ScopedSetup({ service, scope, share, onSignOut, complete, footer, clock }: SetupHostProps) {
  const focused = useIsFocused();
  const [flow] = useState(() => new StudentSetupFlow({ service, scope, share, clock }));
  const { phase, status } = useModel(flow);
  useEffect(() => {
    flow.start();
  }, [flow]);
  useEffect(() => () => flow.dispose(), [flow]);

  if (phase === "complete" && status && (status.nextStep === "join" || status.nextStep === "done")) {
    return <>{complete(status.nextStep)}</>;
  }
  return <SetupScreen flow={flow} focused={focused} onSignOut={onSignOut} footer={footer} />;
}

const keys = new WeakMap<AccountScope, string>();
let sequence = 0;

/** A stable key per scope object (two sign-ins of the same user are different scopes). */
function scopeKey(scope: AccountScope): string {
  let key = keys.get(scope);
  if (!key) {
    key = `scope-${++sequence}`;
    keys.set(scope, key);
  }
  return key;
}
