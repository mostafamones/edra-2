import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { SettingsRow } from "@/components/shared/settings-row";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { saveWeekStart } from "../preference-actions";
import { useWeekStart, weekStartKey } from "../preferences";

/** The first day of the week on calendars and date pickers. */
export function WeekStartSettings() {
  const preference = useWeekStart(), client = useQueryClient();
  const [pending, setPending] = useState(false), [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  async function change(value: string) {
    if (busy.current || !preference.userId) return;
    busy.current = true; setPending(true); setError(null);
    try {
      const result = await saveWeekStart(value);
      if (!result.ok) { setError(result.message); return; }
      client.setQueryData(weekStartKey(result.userId), result.value);
    } catch { setError("Couldn’t save your first day of the week. Try again."); }
    finally { busy.current = false; setPending(false); }
  }
  return <div>
    <SettingsRow id="week-start" title="Week starts on" description="The first day on calendars and date pickers.">
      <Select value={preference.value} onValueChange={value => void change(value)} disabled={pending || preference.isPending || preference.isError}>
        <SelectTrigger id="week-start" aria-label="Week starts on" className="w-40"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="saturday">Saturday</SelectItem><SelectItem value="sunday">Sunday</SelectItem><SelectItem value="monday">Monday</SelectItem></SelectContent>
      </Select>
    </SettingsRow>
    {(error || preference.isError) && <div role="alert" className="flex flex-wrap items-center gap-2 px-6 pb-4 text-sm text-destructive">{error ?? "Couldn’t load your first day of the week."}{preference.isError && <Button size="sm" variant="outline" onClick={() => void preference.refetch()}>Retry</Button>}</div>}
  </div>;
}
