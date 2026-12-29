import { useState } from "react";
import { format, parseISO } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Alert02Icon, Calendar03Icon, Clock01Icon } from "@hugeicons/core-free-icons";
import { useAcademyScope } from "@/modules/auth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { AppCalendar as Calendar } from "@/components/shared/app-calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { setPlannedDate } from "../curriculum-actions";
import { formatRuntime, knownRuntime, LONG_LESSON_SECONDS } from "../curriculum";
import type { ContentDetail } from "../data";
import type { ContentItem } from "../types";

const META = "inline-flex items-center gap-1.5";

/** The lesson's combined known video runtime; over four hours is flagged as an authoring target, never blocked. */
export function LessonRuntime({ items, assets }: { items: ContentItem[]; assets: ContentDetail["assets"] }) {
  const { seconds, unknown } = knownRuntime(items, assets);
  if (!seconds && !unknown) return null;
  const long = seconds > LONG_LESSON_SECONDS;
  const label = `${formatRuntime(seconds)}${unknown ? "+" : ""}`;
  return <Tooltip delayDuration={500}><TooltipTrigger asChild>
    <span className={cn(META, "tabular-nums", long && "text-amber-600 dark:text-amber-400")}>
      <HugeiconsIcon icon={long ? Alert02Icon : Clock01Icon} size={16} strokeWidth={1.5} aria-hidden="true" />{label}
      <span className="sr-only">{long ? " of video, over 4 hours" : " of video"}</span>
    </span>
  </TooltipTrigger><TooltipContent>{long ? "Over 4 hours of video" : "Video runtime"}{unknown ? " · some lengths unknown" : ""}</TooltipContent></Tooltip>;
}

/** A never-published lesson's private planned publication date. It schedules nothing; publishing clears it. */
export function PlannedDate({ academyId, lessonId, value, editable }: { academyId: string; lessonId: string; value: string | null | undefined; editable: boolean }) {
  const cache = useQueryClient(), isCurrent = useAcademyScope();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const selected = value ? parseISO(value) : undefined;
  if (!editable) return selected ? <span className={META}><HugeiconsIcon icon={Calendar03Icon} size={16} strokeWidth={1.5} aria-hidden="true" />Planned {format(selected, "MMM d, yyyy")}</span> : null;
  async function save(date: string | null) {
    setBusy(true); setOpen(false);
    try {
      const result = await setPlannedDate({ academyId, lessonId, date });
      if (!result.ok && isCurrent(academyId)) toast.error(result.message);
    } catch { if (isCurrent(academyId)) toast.error("Could not reach the server. Check your connection and try again."); }
    finally { setBusy(false); if (isCurrent(academyId)) void cache.invalidateQueries({ queryKey: ["content", academyId] }); }
  }
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <Button variant="ghost" size="xs" disabled={busy} className="-mx-1.5 h-6 gap-1.5 px-1.5 font-normal text-muted-foreground">
        <HugeiconsIcon icon={Calendar03Icon} size={16} strokeWidth={1.5} aria-hidden="true" />{selected ? `Planned ${format(selected, "MMM d, yyyy")}` : "Planned date"}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-auto p-0">
      <Calendar mode="single" selected={selected} defaultMonth={selected} onSelect={date => { if (date) void save(format(date, "yyyy-MM-dd")); }} />
      {selected && <div className="border-t p-2"><Button variant="ghost" size="sm" className="w-full" onClick={() => void save(null)}>Clear</Button></div>}
    </PopoverContent>
  </Popover>;
}
