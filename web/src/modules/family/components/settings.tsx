import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { SettingsGroup } from "@/components/shared/settings-group";
import { SettingsRow } from "@/components/shared/settings-row";
import { AcademyGate } from "@/modules/auth";
import type { AcademyEntry } from "@/modules/academies";

import { fetchMessageSettings, updateMessageSettings } from "../actions";
import { parentReportKeys } from "../queries";

const DELIVERY = { live: "Live", test: "Test recipients only", off: "Not configured" } as const;

/** Parent notifications: the academy's WhatsApp update switch and delivery readiness. */
export function ParentNotificationSettings() {
  return <AcademyGate>{academy => <Settings key={academy.id} academy={academy} />}</AcademyGate>;
}

function Settings({ academy }: { academy: AcademyEntry }) {
  const client = useQueryClient();
  const key = parentReportKeys.settings(academy.id);
  const settings = useQuery({
    queryKey: key,
    queryFn: async () => { const result = await fetchMessageSettings(academy.id); if (!result.ok) throw new Error(result.message); return result.data; },
  });
  const save = useMutation({
    mutationFn: async (enabled: boolean) => { const result = await updateMessageSettings(academy.id, enabled); if (!result.ok) throw new Error(result.message); return result.data; },
    onSuccess: data => client.setQueryData(key, data),
    onError: error => toast.error(error.message),
  });
  if (settings.isPending) return <Skeleton className="h-36 w-full rounded-lg" />;
  if (settings.isError) {
    return (
      <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
        {settings.error.message}
        <Button variant="outline" size="sm" onClick={() => void settings.refetch()}>Retry</Button>
      </div>
    );
  }
  const data = settings.data;
  return (
    <SettingsGroup title="WhatsApp updates">
      <SettingsRow id="parent-updates" title="Academic updates">
        <Switch id="parent-updates" checked={data.enabled} disabled={!data.canManage || save.isPending} onCheckedChange={value => save.mutate(value)} />
      </SettingsRow>
      <SettingsRow title="Delivery">
        <Badge variant={data.delivery === "live" && !data.development ? "secondary" : "outline"}>
          {data.development ? "Development academy" : DELIVERY[data.delivery]}
        </Badge>
      </SettingsRow>
    </SettingsGroup>
  );
}
