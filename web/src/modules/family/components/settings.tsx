import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsGroup } from "@/components/shared/settings-group";
import { SettingsSkeleton, SkeletonGroup, SkeletonRow } from "@/components/shared/settings-skeleton";
import { SettingsRow } from "@/components/shared/settings-row";
import type { AcademyEntry } from "@/modules/academies";

import { updateParentSender } from "../actions";
import type { MessageSettings } from "../sender.server";
import { AccountSettings } from "./account";
import { ConnectDialog } from "./connect";
import { messageSettingsOptions, useSettingsChange } from "./change";

export { messageSettingsOptions };

const DELIVERY = { live: "Live", test: "Test recipients only", off: "Not configured" } as const;

/** Mirrors the WhatsApp updates group with Edra as sender: an updates badge, the sender with its 32px action, then delivery. */
export function DeliverySkeleton() {
  return (
    <SkeletonGroup title="w-36">
      <SkeletonRow title="w-32" control="h-5 w-24 rounded-full" />
      <SkeletonRow title="w-14" control="h-8 w-52" />
      <SkeletonRow title="w-16" control="h-5 w-24 rounded-full" />
    </SkeletonGroup>
  );
}

/** WhatsApp updates are always on; managers see the sender and its readiness. */
export function DeliverySettings({ academy }: { academy: AcademyEntry }) {
  const settings = useQuery(messageSettingsOptions(academy.id));
  if (settings.isPending) {
    return (
      <SettingsSkeleton label="Loading parent notifications">
        <DeliverySkeleton />
      </SettingsSkeleton>
    );
  }
  if (settings.isError) {
    return (
      <Alert variant="destructive">
        <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} aria-hidden="true" />
        <AlertTitle>Couldn’t load parent notifications</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-3">
          <span className="min-w-0 break-words">{settings.error.message}</span>
          <Button variant="outline" size="sm" disabled={settings.isFetching} onClick={() => void settings.refetch()}>Try again</Button>
        </AlertDescription>
      </Alert>
    );
  }
  return <Settings academy={academy} settings={settings.data} />;
}

function Settings({ academy, settings }: { academy: AcademyEntry; settings: MessageSettings }) {
  const change = useSettingsChange(academy.id);
  const { development, delivery, provider, account, canEdit } = settings;
  const busy = change.isPending;
  const update = (next: { provider?: "edra" | "own" }) =>
    change.mutate(() => updateParentSender(academy.id, next));
  return (
    <div className="flex flex-col gap-10">
      <SettingsGroup title="WhatsApp updates">
        <SettingsRow title="Academic updates"><Badge variant="secondary">{development ? "Off in development academies" : "Always on"}</Badge></SettingsRow>
        <SettingsRow id="parent-sender" title="Sender">
          {account ? (
            <Select value={provider} disabled={!canEdit || busy} onValueChange={value => update({ provider: value as "edra" | "own" })}>
              <SelectTrigger id="parent-sender" size="sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="edra">Edra</SelectItem>
                <SelectItem value="own">{account.displayPhone ?? "Your WhatsApp account"}</SelectItem>
              </SelectContent>
            </Select>
          ) : canEdit ? (
            <div className="flex items-center gap-3">
              <span className="text-sm">Edra</span>
              <ConnectDialog academyId={academy.id} account={null} trigger="Use your own account" />
            </div>
          ) : <span className="text-sm">Edra</span>}
        </SettingsRow>
        {provider === "edra" && (
          <SettingsRow title="Delivery"><Badge variant={delivery === "live" ? "secondary" : "outline"}>{DELIVERY[delivery]}</Badge></SettingsRow>
        )}
      </SettingsGroup>
      {account && <AccountSettings academyId={academy.id} settings={settings} />}
    </div>
  );
}
