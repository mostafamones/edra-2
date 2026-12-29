import { queryOptions, useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon } from "@hugeicons/core-free-icons";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { SettingsGroup } from "@/components/shared/settings-group";
import { SettingsSkeleton, SkeletonGroup, SkeletonRow } from "@/components/shared/settings-skeleton";
import { SettingsRow } from "@/components/shared/settings-row";
import type { AcademyEntry } from "@/modules/academies";

import { fetchMessageSettings } from "../actions";
import { parentReportKeys } from "../queries";

const DELIVERY = { live: "Live", test: "Test recipients only", off: "Not configured" } as const;

export function messageSettingsOptions(academyId: string) {
  return queryOptions({
    queryKey: parentReportKeys.settings(academyId),
    queryFn: async () => { const result = await fetchMessageSettings(academyId); if (!result.ok) throw new Error(result.message); return result.data; },
  });
}

/** WhatsApp updates are always on; managers see whether they can be delivered. */
export function DeliverySettings({ academy }: { academy: AcademyEntry }) {
  const settings = useQuery(messageSettingsOptions(academy.id));
  if (settings.isPending) {
    return (
      <SettingsSkeleton label="Loading parent notifications">
        <SkeletonGroup title="w-36">
          <SkeletonRow title="w-32" control="h-5 w-20 rounded-sm" />
          <SkeletonRow title="w-16" control="h-5 w-12 rounded-sm" />
        </SkeletonGroup>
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
  const { development, delivery } = settings.data;
  return (
    <SettingsGroup title="WhatsApp updates">
      <SettingsRow title="Academic updates"><Badge variant="secondary">{development ? "Off in development academies" : "Always on"}</Badge></SettingsRow>
      <SettingsRow title="Delivery"><Badge variant={delivery === "live" ? "secondary" : "outline"}>{DELIVERY[delivery]}</Badge></SettingsRow>
    </SettingsGroup>
  );
}
