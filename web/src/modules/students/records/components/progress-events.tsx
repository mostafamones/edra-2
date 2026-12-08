import Link from "@/components/shared/link";
import { useSheetLink } from "@/components/shared/sheet-stack";
import { formatAcademyLong } from "@/lib/academy-time";
import type { ProgressLesson } from "../progress";

const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" });
const STATUS = { present: "Present", late: "Late", absent: "Absent", excused: "Excused", unknown: "Unknown" } as const;
const VIEWING = { partial: "Partly watched", none: null, unavailable: "Viewing unavailable", watched: "Watched" } as const;

type Event = { key: string; at: string | null; label: string; session?: { id: string; title: string } };

/** A Progress row's dated attendance, replacement, viewing and submission events, oldest first. */
export function ProgressEvents({ lesson, base }: { lesson: ProgressLesson; base: string }) {
  const sheetLink = useSheetLink();
  const titles = new Map(lesson.attendance.map(event => [event.sessionId, event.title]));
  const events: Event[] = lesson.attendance.map(event => ({
    key: `session:${event.sessionId}`,
    at: event.startedAt,
    label: event.replacementFor
      ? `${STATUS[event.status]} · Replacement for ${titles.get(event.replacementFor) ?? "a missed session"}`
      : `${STATUS[event.status]}${event.replacedBy ? " · Replaced" : ""}${event.mandatory ? "" : " · Optional"}`,
    session: { id: event.sessionId, title: event.title },
  }));
  if (lesson.viewing.firstOpenedAt) events.push({ key: "opened", at: lesson.viewing.firstOpenedAt, label: "Opened explanation" });
  for (const finish of lesson.viewing.finishes) events.push({ key: `watched:${finish.at}`, at: finish.at, label: finish.current ? "Watched explanations" : "Watched earlier explanations" });
  // Watched before finish dates were kept: a status without a date.
  if (lesson.viewing.status === "watched" && !lesson.viewing.finishedAt) events.push({ key: "watched", at: null, label: "Watched · date not recorded" });
  else if (lesson.viewing.status !== "watched" && VIEWING[lesson.viewing.status] && (lesson.viewing.status === "unavailable" || !lesson.viewing.firstOpenedAt))
    events.push({ key: "viewing", at: null, label: VIEWING[lesson.viewing.status]! });
  for (const submission of lesson.submissions) events.push({ key: `submitted:${submission.itemId}`, at: submission.submittedAt, label: `Submitted ${submission.kind === "assignment" ? "assignment" : "exam"}` });
  events.sort((a, b) => (a.at ?? "￿").localeCompare(b.at ?? "￿"));
  if (!events.length) return null;

  return (
    <ol className="space-y-1.5 text-sm" aria-label={`${lesson.title} activity`}>
      {events.map(event => (
        <li key={event.key} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="w-24 shrink-0 text-xs tabular-nums text-muted-foreground">
            {event.at ? <time dateTime={event.at} title={formatAcademyLong(event.at)}>{date.format(new Date(event.at))}</time> : "—"}
          </span>
          <span className="min-w-0">{event.label}</span>
          {event.session && (
            <Link dir="auto" className="min-w-0 truncate rounded text-xs text-muted-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              href={`${base}/attendance/${event.session.id}`} onClick={sheetLink({ kind: "session", sessionId: event.session.id })}>
              {event.session.title}
            </Link>
          )}
        </li>
      ))}
    </ol>
  );
}
