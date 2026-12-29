import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { SettingsRow } from "@/components/shared/settings-row";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { DesktopAlerts } from "../desktop-alerts";
import { saveDesktopAlert } from "../preference-actions";
import { desktopAlertsKey, useDesktopAlerts } from "../preferences";

const ROWS: { key: keyof DesktopAlerts; title: string; description: string }[] = [
  { key: "messages", title: "Messages", description: "New messages in concerns you follow." },
  { key: "mentions", title: "Mentions", description: "When someone mentions you." },
  { key: "added", title: "Added to a concern", description: "When you're added to a concern." },
];

/**
 * Which events raise a desktop notification, through web push and the desktop app. The choices are saved to the
 * account now; delivery arrives with those builds. Each switch saves on its own.
 */
export function DesktopAlertSettings() {
  const alerts = useDesktopAlerts(), client = useQueryClient();
  const [pending, setPending] = useState<keyof DesktopAlerts | null>(null), [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  async function toggle(alert: keyof DesktopAlerts, on: boolean) {
    if (busy.current || !alerts.userId || !alerts.data) return;
    busy.current = true; setPending(alert); setError(null);
    const key = desktopAlertsKey(alerts.userId);
    const previous = alerts.data;
    client.setQueryData(key, { ...previous, [alert]: on });
    try {
      const result = await saveDesktopAlert({ alert, on });
      if (!result.ok) { client.setQueryData(key, previous); setError(result.message); return; }
      client.setQueryData(desktopAlertsKey(result.userId), result.alerts);
    } catch { client.setQueryData(key, previous); setError("Couldn’t save your notification choice. Try again."); }
    finally { busy.current = false; setPending(null); }
  }
  return <div className="divide-y divide-border/60">
    {ROWS.map(row => (
      <SettingsRow key={row.key} id={`desktop-${row.key}`} title={row.title} description={row.description}>
        <Switch id={`desktop-${row.key}`} checked={alerts.data?.[row.key] ?? true} disabled={Boolean(pending) || !alerts.data}
          onCheckedChange={on => void toggle(row.key, on)} />
      </SettingsRow>
    ))}
    {(error || alerts.isError) && <div role="alert" className="flex flex-wrap items-center gap-2 px-6 py-4 text-sm text-destructive">{error ?? "Couldn’t load your notification choices."}{alerts.isError && <Button size="sm" variant="outline" onClick={() => void alerts.refetch()}>Retry</Button>}</div>}
  </div>;
}
