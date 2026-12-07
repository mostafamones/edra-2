import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import {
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
import { TapTooltip } from "@/components/shared/tap-tooltip";
import { studentAcademyPath, studentListPath } from "@/lib/routing";
import { cn } from "@/lib/utils";
import { useAuth } from "@/modules/auth";

import { loadLearningLesson } from "../access/actions";
import { accessLabels, learningDate, type LearningList } from "../access/types";
import { LessonFacts, type LessonFact } from "../components/facts";
import { unwrapContent } from "../types";
import { timeLeft } from "./time-left";

export type Lesson = LearningList["lessons"][number];
type Kind = Lesson["contents"][number]["kind"];

export const NEW_FOR = 7 * 24 * 60 * 60_000;

export const KINDS: Record<Kind, { icon: typeof Video01Icon; label: string; one: string; many: string; tracked: boolean }> = {
  video: { icon: Video01Icon, label: "Videos", one: "video", many: "videos", tracked: true },
  document: { icon: File02Icon, label: "Files", one: "file", many: "files", tracked: false },
  assignment: { icon: AssignmentsIcon, label: "Assignments", one: "assignment", many: "assignments", tracked: true },
  exam: { icon: Note01Icon, label: "Exams", one: "exam", many: "exams", tracked: true },
};
export const ORDER: Kind[] = ["video", "assignment", "exam", "document"];

type Shown = ReturnType<typeof describe>;

/** Everything both layouts show, derived once from the lesson and the page clock. */
function describe(lesson: Lesson, slug: string, now: number) {
  const expiredByClock = lesson.access.status === "active" && !!lesson.access.expiresAt && new Date(lesson.access.expiresAt).getTime() <= now;
  const status = expiredByClock ? "expired" : lesson.access.status;
  const expiresAt = lesson.access.expiresAt;
  const { completed = 0, total = 0 } = lesson.progress ?? {};
  const started = lesson.progress?.items.some((item) => item.completed || (item.watchedSeconds ?? 0) > 0) ?? false;
  const done = total > 0 && completed === total;
  const locked = status !== "active";
  return {
    title: lesson.title,
    href: studentAcademyPath(slug, `lessons/${lesson.id}`),
    assignmentsHref: lesson.contents.some((entry) => entry.kind === "assignment" && entry.total > 0) ? studentListPath("assignments", slug, { lesson: lesson.id }) : null,
    status, expiresAt, locked, completed, total, started, done,
    // A finished course reads as completed even after its access lapses.
    complete: done && (status === "active" || status === "expired"),
    percent: total ? Math.floor(completed / total * 100) : 0,
    fresh: !locked && !started && !done && now - new Date(lesson.publishedAt).getTime() < NEW_FOR,
    left: status === "active" && expiresAt ? timeLeft(expiresAt, now) : null,
    contents: ORDER.flatMap((kind) => lesson.contents.filter((entry) => entry.kind === kind && entry.total > 0)),
    action: status === "locked" ? "Unlock" : status === "expired" ? (done ? "View" : "Renew") : status === "revoked" ? "View" : done ? "Review" : started ? "Continue" : "Start",
  };
}

/** Grid tracks for list rows: icon tile, course details, progress (sm), and actions. */
export const COURSE_ROWS = "grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-2 sm:grid-cols-[auto_minmax(0,1fr)_10rem_auto]";

/**
 * A content lesson as a student course: status and time left, completion progress, material counts,
 * and the next step. `grid` is a card; `list` is a full-width row aligned on `COURSE_ROWS`.
 */
export function CourseCard({ lesson, slug, academyId, academyName, now, layout = "grid" }: { lesson: Lesson; slug: string; academyId: string; academyName: string; now: number; layout?: "grid" | "list" }) {
  const shown = describe(lesson, slug, now);
  const showProgress = shown.total > 0 && (!shown.locked || (shown.status === "expired" && (shown.started || shown.done)));

  if (layout === "list") {
    return (
      <Card size="sm" className="relative col-span-full grid grid-cols-subgrid items-center gap-x-3.5 gap-y-0 rounded-xl bg-muted/50 px-4 py-3 shadow-none transition-colors hover:bg-muted/70 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50">
        <CourseTile shown={shown} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Link href={shown.href} crumb={shown.title} dir="auto" className="min-w-0 truncate font-heading text-sm font-semibold leading-snug text-foreground outline-none after:absolute after:inset-0 after:rounded-xl sm:text-base">
              {lesson.title}
            </Link>
            <StatusBadges shown={shown} />
          </div>
          <div className="relative z-10 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
            <Badge variant="outline" dir="auto" className="max-w-full truncate text-muted-foreground">{academyName}</Badge>
            <ClassBadges lesson={lesson} />
            <Expiry shown={shown} />
            {showProgress && <span className="tabular-nums sm:hidden">{progressSummary(shown)} · {shown.percent}%</span>}
          </div>
        </div>
        <div className="relative z-10 hidden sm:block">
          {showProgress && (
            <ProgressDetails shown={shown}>
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className={cn(shown.complete ? "font-medium text-primary" : "text-muted-foreground")}>{progressSummary(shown)}</span>
                <span className="text-muted-foreground">{shown.percent}%</span>
              </div>
              <ProgressBar shown={shown} />
            </ProgressDetails>
          )}
        </div>
        <div className="relative z-10 flex items-center justify-end gap-1.5">
          <AssignmentsLink shown={shown} title={lesson.title} />
          <ActionCue shown={shown} />
        </div>
      </Card>
    );
  }

  return (
    <Card size="sm" className="relative h-full gap-0 rounded-xl bg-muted/50 py-0 shadow-none transition-colors hover:bg-muted/70 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50">
      <div className="flex items-center gap-3 p-4 pb-3">
        <CourseTile shown={shown} />
        <h3 dir="auto" className="line-clamp-2 min-w-0 flex-1 font-heading text-base font-semibold leading-snug text-foreground">
          <Link href={shown.href} crumb={shown.title} className="outline-none after:absolute after:inset-0 after:rounded-xl">{lesson.title}</Link>
        </h3>
        <div className="relative z-10 flex shrink-0 flex-wrap items-center justify-end gap-1.5 self-start">
          <StatusBadges shown={shown} />
        </div>
      </div>
      <div className="mt-auto flex flex-col gap-3 px-4 pb-3.5">
        {shown.left && (
          <div className="relative z-10 flex flex-wrap items-center gap-2">
            <Expiry shown={shown} />
          </div>
        )}

        {/* Badges sit where the completion count was: the academy, then the lesson's type and field. */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap gap-1">
            <Badge variant="outline" dir="auto" className="max-w-full truncate text-muted-foreground">{academyName}</Badge>
            <ClassBadges lesson={lesson} />
          </div>
          {showProgress && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{shown.percent}%</span>}
        </div>
      </div>

      {/* The progress bar doubles as the divider above the footer. */}
      {showProgress && <ProgressBar shown={shown} className="h-1 rounded-none" />}
      <div className={cn("flex min-h-10 shrink-0 items-center justify-between gap-2 px-4 py-2 text-xs text-muted-foreground", !showProgress && "border-t border-border")}>
        {shown.contents.length > 0 ? <CourseFacts shown={shown} lessonId={lesson.id} academyId={academyId} /> : <span>No materials</span>}
        <div className="relative z-10 ml-auto flex shrink-0 items-center gap-1.5">
          <AssignmentsLink shown={shown} title={lesson.title} />
          <ActionCue shown={shown} />
        </div>
      </div>
    </Card>
  );
}

/** The lesson's published type and field. */
export function ClassBadges({ lesson }: { lesson: Lesson }) {
  return <>
    {lesson.type && <Badge variant="secondary" dir="auto" className="max-w-full truncate"><span className="sr-only">Type: </span>{lesson.type.name}</Badge>}
    {lesson.field && <Badge variant="outline" dir="auto" className="max-w-full truncate text-muted-foreground"><span className="sr-only">Field: </span>{lesson.field.name}</Badge>}
  </>;
}

function CourseTile({ shown }: { shown: Shown }) {
  const icon = shown.status === "locked" || shown.status === "revoked"
    ? LockIcon
    : shown.complete
      ? CheckmarkCircle02Icon
      : shown.status === "expired"
        ? Clock01Icon
        : Book02Icon;
  return (
    <span className={cn(
      "flex size-10 shrink-0 items-center justify-center rounded-lg",
      shown.complete ? "bg-primary/10 text-primary dark:bg-primary/20" : "bg-foreground/5 text-muted-foreground",
    )}>
      <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-5" aria-hidden="true" />
    </span>
  );
}

function StatusBadges({ shown }: { shown: Shown }) {
  if (shown.locked && !shown.complete) return <Badge variant={shown.status === "locked" ? "secondary" : "destructive"}>{accessLabels[shown.status]}</Badge>;
  if (shown.complete) return <Badge variant="secondary" className="bg-primary/10 text-primary dark:bg-primary/20">Completed</Badge>;
  if (shown.fresh) return <Badge variant="secondary" className="bg-primary/10 text-primary dark:bg-primary/20"><HugeiconsIcon icon={SparklesIcon} strokeWidth={1.5} aria-hidden="true" />New</Badge>;
  return null;
}

function Expiry({ shown }: { shown: Shown }) {
  if (!shown.left || !shown.expiresAt) return null;
  const when = learningDate(shown.expiresAt);
  return (
    <TapTooltip content={<>Expires on: {when}</>}>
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
    </TapTooltip>
  );
}

function progressSummary(shown: Shown) {
  if (shown.done) return "Completed";
  if (shown.started) return `${shown.completed} of ${shown.total} completed`;
  return "Not started";
}

function ProgressBar({ shown, className = "h-1.5" }: { shown: Shown; className?: string }) {
  return (
    <Progress
      value={shown.percent}
      aria-label="Course completion"
      aria-valuetext={`${shown.completed} of ${shown.total} completed`}
      className={cn(className, shown.locked && !shown.complete && "[&_[data-slot=progress-indicator]]:bg-muted-foreground/50")}
    />
  );
}

function ProgressDetails({ shown, children }: { shown: Shown; children: React.ReactNode }) {
  return (
    <TapTooltip
      sideOffset={6}
      className="flex flex-wrap gap-1.5"
      content={shown.contents.map((entry) => (
        <span key={entry.kind} className="whitespace-nowrap rounded border border-background/20 px-1.5 py-0.5 tabular-nums">
          {KINDS[entry.kind].label} {KINDS[entry.kind].tracked ? `${entry.completed}/${entry.total}` : entry.total}
        </span>
      ))}
    >
      <div tabIndex={0} aria-label={`Course completion: ${shown.completed} of ${shown.total}. ${shown.contents.map((entry) => `${KINDS[entry.kind].label}: ${KINDS[entry.kind].tracked ? `${entry.completed} of ` : ""}${entry.total}`).join(", ")}`} className="flex flex-col gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {children}
      </div>
    </TapTooltip>
  );
}

/** The material counts as the staff-style popover buttons; the titles load from the course on first open. */
export function CourseFacts({ shown, lessonId, academyId }: { shown: Pick<Shown, "contents">; lessonId: string; academyId: string }) {
  const { user } = useAuth();
  const [wanted, setWanted] = useState(false);
  // Shares the course page's cache entry, scoped to the signed-in account.
  const query = useQuery({
    queryKey: ["learning", user?.id, academyId, "lesson", lessonId], enabled: wanted && !!user, staleTime: 60_000,
    queryFn: async () => unwrapContent(await loadLearningLesson({ academyId, lessonId })).lesson,
  });
  const done = new Map(query.data?.progress?.items.map((item) => [item.itemId, item.completed]));
  const facts: LessonFact[] = shown.contents.map((entry) => {
    const kind = KINDS[entry.kind];
    const items = query.data?.items.filter((item) => entry.kind === "video" ? item.kind === "explanation"
      : entry.kind === "document" ? item.kind === "document"
      : item.kind === "assessment" && item.assessmentKind === entry.kind);
    return {
      key: entry.kind, icon: kind.icon, label: kind.label, count: entry.total,
      rows: items?.map((item) => ({ title: item.title, note: kind.tracked && done.get(item.id) ? (entry.kind === "video" ? "Watched" : "Completed") : undefined })) ?? null,
    };
  });
  // -ml lines the first icon up with the card's content edge.
  return <LessonFacts facts={facts} onOpen={() => setWanted(true)} error={query.isError} className="-ml-1.5 min-w-0 flex-wrap" />;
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
    <Button size="xs" variant={shown.locked ? "outline" : "default"} asChild>
      <Link href={shown.href} crumb={shown.title}>{shown.action}</Link>
    </Button>
  );
}
