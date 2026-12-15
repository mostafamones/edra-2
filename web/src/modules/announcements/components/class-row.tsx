import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Calendar03Icon, CalendarRemove01Icon } from "@hugeicons/core-free-icons";

import Link from "@/components/shared/link";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";

import type { LinkedClass } from "../validation";

const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, weekday: "short", day: "numeric", month: "short" });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, hour: "numeric", minute: "2-digit", hour12: true });
const time = (iso: string) => TIME.format(new Date(iso)).replace(" ", " ").toUpperCase();

/** One linked class: name, date and time range. Links only where the viewer has an authorized destination. */
export function ClassRow({ linked, href }: { linked: NonNullable<LinkedClass>; href?: string | null }) {
  const range = `${time(linked.startsAt)}${linked.endsAt ? ` – ${time(linked.endsAt)}` : ""}`;
  const body = (
    <>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <HugeiconsIcon icon={linked.available ? Calendar03Icon : CalendarRemove01Icon} strokeWidth={1.5} className="size-4.5" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span dir="auto" className="truncate text-sm font-medium">{linked.title}</span>
        <span className="truncate text-xs text-muted-foreground tabular-nums">
          {linked.available ? `${DAY.format(new Date(linked.startsAt))} · ${range}` : "Class unavailable"}
        </span>
      </span>
      {href && linked.available && <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
    </>
  );
  const className = "flex items-center gap-3 rounded-xl border p-2.5";
  return href && linked.available
    ? <Link href={href} className={`${className} transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50`}>{body}</Link>
    : <div className={className}>{body}</div>;
}
