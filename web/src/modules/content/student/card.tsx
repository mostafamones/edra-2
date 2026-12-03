import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  AssignmentsIcon,
  Book02Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  File02Icon,
  LockIcon,
  Note01Icon,
  SparklesIcon,
  Video01Icon,
} from "@hugeicons/core-free-icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { studentAcademyPath, studentListPath } from "@/lib/routing";
import { cn } from "@/lib/utils";

import { accessLabels, learningDate, type LearningList } from "../access/types";
import { timeLeft } from "./time-left";

type Unit = LearningList["units"][number];
type Kind = Unit["contents"][number]["kind"];

const NEW_FOR = 7 * 24 * 60 * 60_000;
const added = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Cairo" });

const KINDS: Record<Kind, { icon: typeof Video01Icon; label: string; one: string; many: string; tracked: boolean }> = {
  video: { icon: Video01Icon, label: "Videos", one: "video", many: "videos", tracked: true },
  document: { icon: File02Icon, label: "Files", one: "file", many: "files", tracked: false },
  assignment: { icon: AssignmentsIcon, label: "Assignments", one: "assignment", many: "assignments", tracked: true },
  exam: { icon: Note01Icon, label: "Exams", one: "exam", many: "exams", tracked: true },
};
const ORDER: Kind[] = ["video", "assignment", "exam", "document"];

type Shown = ReturnType<typeof describe>;

/** Everything both layouts show, derived once from the unit and the page clock. */
function describe(unit: Unit, slug: string, now: number) {
  const expiredByClock = unit.access.status === "active" && !!unit.access.expiresAt && new Date(unit.access.expiresAt).getTime() <= now;
  const status = expiredByClock ? "expired" : unit.access.status;
  const expiresAt = unit.access.expiresAt;
  const { completed = 0, total = 0 } = unit.progress ?? {};
  const started = unit.progress?.items.some((item) => item.completed || (item.watchedSeconds ?? 0) > 0) ?? false;
  const done = total > 0 && completed === total;
  const locked = status !== "active";
  return {
    href: studentAcademyPath(slug, `units/${unit.id}`),
    assignmentsHref: unit.contents.some((entry) => entry.kind === "assignment" && entry.total > 0) ? studentListPath("assignments", slug, { unit: unit.id }) : null,
    status, expiresAt, locked, completed, total, started, done,
    percent: total ? Math.floor(completed / total * 100) : 0,
    fresh: !locked && !started && !done && now - new Date(unit.publishedAt).getTime() < NEW_FOR,
    left: status === "active" && expiresAt ? timeLeft(expiresAt, now) : null,
    contents: ORDER.flatMap((kind) => unit.contents.filter((entry) => entry.kind === kind && entry.total > 0)),
    action: status === "locked" ? "Unlock" : status === "expired" ? "Renew" : status === "revoked" ? "View" : done ? "Review" : started ? "Continue" : "Start",
  };
}

/** Grid tracks for list rows: icon tile, course details, progress (sm), and actions. */
export const COURSE_ROWS = "grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-2 sm:grid-cols-[auto_minmax(0,1fr)_10rem_auto]";

/**
 * A content unit as a student course: status and time left, completion progress, material counts,
 * and the next step. `grid` is a card; `list` is a full-width row aligned on `COURSE_ROWS`.
 */
export function CourseCard({ unit, slug, academyName, now, layout = "grid" }: { unit: Unit; slug: string; academyName: string; now: number; layout?: "grid" | "list" }) {
  const shown = describe(unit, slug, now);
  const showProgress = shown.total > 0 && (!shown.locked || (shown.status === "expired" && (shown.started || shown.done)));

  if (layout === "list") {
    return (
      <Card size="sm" className="relative col-span-full grid grid-cols-subgrid items-center gap-x-3.5 gap-y-0 rounded-xl border bg-card px-4 py-3 shadow-none transition-colors hover:bg-muted/30 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50">
        <CourseTile shown={shown} />
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Link href={shown.href} dir="auto" className="min-w-0 truncate font-heading text-sm font-semibold leading-snug text-foreground outline-none after:absolute after:inset-0 after:rounded-xl sm:text-base">
              {unit.title}
            </Link>
            <StatusBadges shown={shown} />
          </div>
          <div className="relative z-10 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
            <span dir="auto" className="truncate font-medium">{academyName}</span>
            <Expiry shown={shown} />
            {showProgress && <span className="tabular-nums sm:hidden">{progressSummary(shown)} · {shown.percent}%</span>}
          </div>
        </div>
        <div className="relative z-10 hidden sm:block">
          {showProgress && (
            <ProgressDetails shown={shown}>
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className={cn(shown.done && !shown.locked ? "font-medium text-primary" : "text-muted-foreground")}>{progressSummary(shown)}</span>
                <span className="text-muted-foreground">{shown.percent}%</span>
              </div>
              <ProgressBar shown={shown} />
            </ProgressDetails>
          )}
        </div>
        <div className="relative z-10 flex items-center justify-end gap-1.5">
          <AssignmentsLink shown={shown} title={unit.title} />
          <ActionCue shown={shown} />
        </div>
      </Card>
    );
  }

  return (
    <Card size="sm" className="relative h-full gap-0 rounded-xl border bg-card py-0 shadow-none transition-colors hover:bg-muted/30 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50">
      <div className="flex items-start gap-3 p-4 pb-3">
        <CourseTile shown={shown} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 dir="auto" className="line-clamp-2 font-heading text-base font-semibold leading-snug text-foreground">
            <Link href={shown.href} className="outline-none after:absolute after:inset-0 after:rounded-xl">{unit.title}</Link>
          </h3>
          <p dir="auto" className="truncate text-xs text-muted-foreground">{academyName}</p>
        </div>
      </div>

      <div className="mt-auto flex flex-col gap-3 px-4 pb-3.5">
        {(shown.locked || shown.fresh || shown.done || shown.left) && (
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadges shown={shown} />
            </div>
            {shown.left ? <Expiry shown={shown} /> : shown.status === "locked" ? (
              <span className="text-xs text-muted-foreground">Added <time dateTime={unit.publishedAt}>{added.format(new Date(unit.publishedAt))}</time></span>
            ) : null}
          </div>
        )}

        {showProgress && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
              <span className={cn("font-medium", shown.done && !shown.locked ? "text-primary" : "text-muted-foreground")}>
                {progressSummary(shown)}
              </span>
              <span className="text-muted-foreground">{shown.percent}%</span>
            </div>
            <ProgressBar shown={shown} />
          </div>
        )}
      </div>

      <div className="flex min-h-10 shrink-0 items-center justify-between gap-2 border-t border-border/70 px-4 py-2 text-xs text-muted-foreground">
        {shown.contents.length > 0 ? (
          <ul aria-label="Course contents" className="relative z-10 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <Contents shown={shown} />
          </ul>
        ) : (
          <span>No materials</span>
        )}
        <div className="relative z-10 ml-auto flex shrink-0 items-center gap-1.5">
          <AssignmentsLink shown={shown} title={unit.title} />
          <ActionCue shown={shown} />
        </div>
      </div>
    </Card>
  );
}

function CourseTile({ shown }: { shown: Shown }) {
  const icon = shown.status === "locked" || shown.status === "revoked"
    ? LockIcon
    : shown.status === "expired"
      ? Clock01Icon
      : shown.done
        ? CheckmarkCircle02Icon
        : Book02Icon;
  return (
    <span className={cn(
      "flex size-10 shrink-0 items-center justify-center rounded-lg",
      !shown.locked && shown.done ? "bg-primary/10 text-primary dark:bg-primary/20" : "bg-muted text-muted-foreground",
    )}>
      <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-5" aria-hidden="true" />
    </span>
  );
}

function StatusBadges({ shown }: { shown: Shown }) {
  if (shown.locked) {
    return (
      <>
        <Badge variant={shown.status === "locked" ? "secondary" : "destructive"}>{accessLabels[shown.status]}</Badge>
        {shown.status === "expired" && shown.done && <Badge variant="secondary">Completed</Badge>}
      </>
    );
  }
  if (shown.done) return <Badge variant="secondary" className="bg-primary/10 text-primary dark:bg-primary/20">Completed</Badge>;
  if (shown.fresh) return <Badge variant="secondary" className="bg-primary/10 text-primary dark:bg-primary/20"><HugeiconsIcon icon={SparklesIcon} strokeWidth={1.5} aria-hidden="true" />New</Badge>;
  return null;
}

function Expiry({ shown }: { shown: Shown }) {
  if (!shown.left || !shown.expiresAt) return null;
  const when = learningDate(shown.expiresAt);
  return (
    <Tooltip delayDuration={400}>
      <TooltipTrigger asChild>
        {shown.left.urgent ? (
          <Badge variant="destructive" tabIndex={0} aria-label={`Expires on: ${when}`} className="tabular-nums">
            <HugeiconsIcon icon={Clock01Icon} strokeWidth={1.5} aria-hidden="true" />{shown.left.label} left
          </Badge>
        ) : (
          <span tabIndex={0} aria-label={`Expires on: ${when}`} className="inline-flex cursor-default items-center gap-1 rounded-sm text-xs tabular-nums text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <HugeiconsIcon icon={Clock01Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />
            {shown.left.label} left
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent>Expires on: {when}</TooltipContent>
    </Tooltip>
  );
}

function progressSummary(shown: Shown) {
  if (shown.done) return "Completed";
  if (shown.started) return `${shown.completed} of ${shown.total} completed`;
  return "Not started";
}

function ProgressBar({ shown }: { shown: Shown }) {
  return (
    <Progress
      value={shown.percent}
      aria-label="Course completion"
      aria-valuetext={`${shown.completed} of ${shown.total} completed`}
      className={cn("h-1.5", shown.locked && "[&_[data-slot=progress-indicator]]:bg-muted-foreground/50")}
    />
  );
}

function ProgressDetails({ shown, children }: { shown: Shown; children: React.ReactNode }) {
  return (
    <Tooltip delayDuration={400}>
      <TooltipTrigger asChild>
        <div tabIndex={0} aria-label={`Course completion: ${shown.completed} of ${shown.total}. ${shown.contents.map((entry) => `${KINDS[entry.kind].label}: ${KINDS[entry.kind].tracked ? `${entry.completed} of ` : ""}${entry.total}`).join(", ")}`} className="flex flex-col gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {children}
        </div>
      </TooltipTrigger>
      <TooltipContent sideOffset={6} className="flex flex-wrap gap-1.5">
        {shown.contents.map((entry) => (
          <span key={entry.kind} className="whitespace-nowrap rounded border border-background/20 px-1.5 py-0.5 tabular-nums">
            {KINDS[entry.kind].label} {KINDS[entry.kind].tracked ? `${entry.completed}/${entry.total}` : entry.total}
          </span>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}

/** One compact icon + count per material kind; hovering names the kind and completion. */
function Contents({ shown }: { shown: Shown }) {
  return shown.contents.map((entry) => {
    const kind = KINDS[entry.kind];
    const tracked = kind.tracked && shown.status !== "locked";
    const complete = tracked && entry.completed === entry.total && !shown.locked;
    const noun = entry.total === 1 ? kind.one : kind.many;
    const count = tracked ? `${entry.completed}/${entry.total}` : String(entry.total);
    const label = tracked ? `${entry.completed} of ${entry.total} ${noun} completed` : `${entry.total} ${noun}`;
    return (
      <li key={entry.kind}>
        <Tooltip delayDuration={400}>
          <TooltipTrigger asChild>
            <span tabIndex={0} aria-label={label} className={cn("inline-flex cursor-default items-center gap-1 rounded-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring", complete && "font-medium text-primary")}>
              <HugeiconsIcon icon={kind.icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />
              {count}
            </span>
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      </li>
    );
  });
}

function AssignmentsLink({ shown, title }: { shown: Shown; title: string }) {
  if (!shown.assignmentsHref || shown.locked) return null;
  return (
    <Tooltip delayDuration={400}>
      <TooltipTrigger asChild>
        <Button size="icon-xs" variant="ghost" className="text-muted-foreground hover:text-foreground" asChild>
          <Link href={shown.assignmentsHref} aria-label={`Assignments for ${title}`}>
            <HugeiconsIcon icon={AssignmentsIcon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent>Assignments</TooltipContent>
    </Tooltip>
  );
}

function ActionCue({ shown }: { shown: Shown }) {
  return (
    <span aria-hidden="true" className={cn(
      "inline-flex items-center gap-1 font-medium whitespace-nowrap transition-colors",
      shown.locked ? "text-muted-foreground group-hover/card:text-foreground" : "text-foreground group-hover/card:text-primary",
    )}>
      {shown.action}
      <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-3.5 transition-transform group-hover/card:translate-x-0.5 motion-reduce:transition-none" />
    </span>
  );
}
