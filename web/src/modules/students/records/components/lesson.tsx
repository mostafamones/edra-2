import Link from "@/components/shared/link";
import { useSheetLink } from "@/components/shared/sheet-stack";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, ArrowDown01Icon, ArrowUp01Icon, BookOpen01Icon, LockKeyIcon, Task01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { QueryContent } from "@/components/shared/query-content";
import { loadStaffLessonMaterials } from "@/modules/content";
import { formatAcademyLong } from "@/lib/academy-time";
import { cn } from "@/lib/utils";
import type { StudentLesson } from "../overview";
import type { Outcome, ProgressLesson } from "../progress";

const DAY = 86_400_000;
const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" });
const labels = { active: "Available", locked: "Locked", expired: "Expired", revoked: "Revoked" };
const groups = [
  { kind: "explanation", title: "Explanation videos", icon: BookOpen01Icon },
  { kind: "assessment", title: "Assessments", icon: Task01Icon },
];

type LessonInput = Omit<StudentLesson, "progress"> & {
  progress: StudentLesson["progress"] | null;
  viewing?: ProgressLesson["viewing"];
};

function formatDuration(seconds: number): string {
  const mins = Math.round(seconds / 60);
  if (mins < 1) return seconds > 0 ? "<1m" : "0m";
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatElapsed(firstOpenedAt: string | null | undefined, finishedAt: string | null | undefined): string | null {
  if (!firstOpenedAt || !finishedAt) return null;
  const diff = Date.parse(finishedAt) - Date.parse(firstOpenedAt);
  if (!Number.isFinite(diff) || diff < 0) return null;
  const days = Math.round(diff / DAY);
  if (days === 0) return "same day";
  return days === 1 ? "1 day" : `${days} days`;
}

export type LessonNodeState = "done" | "partial" | "attention" | "locked" | "idle";

export function lessonNodeState(lesson: LessonInput, outcome?: Outcome): LessonNodeState {
  const { status } = lesson.access;
  const progress = lesson.progress;
  const allItemsDone = Boolean(progress && progress.total > 0 && progress.completed === progress.total);
  if (outcome?.tone === "good" || allItemsDone) return "done";
  if (outcome?.tone === "bad" || status === "revoked" || (status === "expired" && progress && progress.total > progress.completed)) return "attention";
  if (status === "locked") return "locked";
  if (lesson.viewing?.status === "partial" || (progress && progress.completed > 0) || (progress?.items.some(i => (i.watchedSeconds ?? 0) > 0))) return "partial";
  return "idle";
}

/** One lesson row on the student Progress rail; named materials load lazily on first expansion. */
export function StudentLessonItem({
  lesson,
  academyId,
  base,
  outcome,
  badges,
  isLast = true,
  nextDone = false,
  children,
}: {
  lesson: LessonInput;
  academyId: string;
  base: string;
  outcome?: Outcome;
  badges?: ReactNode;
  isLast?: boolean;
  nextDone?: boolean;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const sheetLink = useSheetLink();
  const materials = useQuery({
    queryKey: ["content", academyId, "lesson", lesson.id, "published-materials"],
    queryFn: ({ signal }) => loadStaffLessonMaterials(academyId, lesson.id, signal),
    enabled: open,
    staleTime: 60_000,
  });
  const { status, expiresAt } = lesson.access;
  const progress = lesson.progress;
  const node = lessonNodeState(lesson, outcome);
  const percent = progress && progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : null;
  const count = !progress ? "" : progress.total ? `${progress.completed} / ${progress.total} completed` : "No tracked items";

  const watchedSeconds = progress?.items.reduce((sum, item) => sum + (item.watchedSeconds ?? 0), 0) ?? 0;
  const durationSeconds = progress?.items.reduce((sum, item) => sum + (item.durationSeconds ?? 0), 0) ?? 0;
  const watchPercent = durationSeconds > 0 ? Math.min(100, Math.round((watchedSeconds / durationSeconds) * 100)) : null;
  const elapsed = formatElapsed(lesson.viewing?.firstOpenedAt, lesson.viewing?.finishedAt);

  const accessExpiredUnfinished = (status === "expired" || status === "revoked") && node !== "done";
  const accessTone = status === "active"
    ? "text-primary"
    : accessExpiredUnfinished
      ? "text-destructive"
      : "text-muted-foreground";

  const outcomeTone = outcome?.tone === "good"
    ? "text-primary"
    : outcome?.tone === "bad"
      ? "text-destructive"
      : "text-muted-foreground";

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="relative flex gap-3.5">
      {/* Continuous vertical progress rail */}
      <div className="relative flex w-6 shrink-0 flex-col items-center pt-0.5" aria-hidden="true">
        <span
          className={cn(
            "relative z-10 flex size-6 items-center justify-center rounded-full transition-colors",
            node === "done" && "bg-primary text-primary-foreground",
            node === "attention" && "bg-destructive/15 text-destructive ring-1 ring-destructive/30",
            node === "partial" && "bg-amber-500/15 text-amber-600 ring-1 ring-amber-500/40 dark:text-amber-400",
            node === "locked" && "bg-muted text-muted-foreground",
            node === "idle" && "border-2 border-muted-foreground/30 bg-background",
          )}
        >
          {node === "done" && <HugeiconsIcon icon={Tick02Icon} strokeWidth={1.5} className="size-3.5" />}
          {node === "attention" && <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} className="size-3.5" />}
          {node === "partial" && <span className="size-2 rounded-full bg-amber-500" />}
          {node === "locked" && <HugeiconsIcon icon={LockKeyIcon} strokeWidth={1.5} className="size-3" />}
        </span>
        {!isLast && (
          <span
            className={cn(
              "mt-1 w-0.5 flex-1 rounded-full",
              node === "done" && nextDone ? "bg-primary/40" : "bg-border",
            )}
          />
        )}
      </div>

      {/* Lesson progress content */}
      <div className={cn("min-w-0 flex-1 pb-5", !isLast && "border-b border-border/60 mb-4")}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="min-w-0 font-sans text-sm font-semibold leading-snug">
                <Link
                  dir="auto"
                  className="break-words rounded hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  href={`${base}/content/${lesson.id}`}
                  onClick={sheetLink({ kind: "lesson", lessonId: lesson.id })}
                >
                  {lesson.title}
                </Link>
              </h3>
              {badges}
            </div>

            {/* Primary status + access window line */}
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              {outcome && <span className={cn("font-medium", outcomeTone)}>{outcome.label}</span>}
              {outcome && <span className="text-muted-foreground/50" aria-hidden="true">·</span>}
              <span className={accessTone}>
                {expiresAt ? (
                  <time dateTime={expiresAt} title={formatAcademyLong(expiresAt)}>
                    {status === "expired" ? "Expired " : `${labels[status]} until `}
                    {date.format(new Date(expiresAt))}
                  </time>
                ) : labels[status]}
              </span>
              {elapsed && (
                <>
                  <span className="text-muted-foreground/50" aria-hidden="true">·</span>
                  <span className="tabular-nums text-muted-foreground">{elapsed}</span>
                </>
              )}
            </div>
          </div>

          {progress && status !== "locked" && (
            <CollapsibleTrigger asChild>
              <Button
                variant="ghost"
                size="xs"
                className="-mr-1.5 shrink-0 gap-1 text-muted-foreground"
                aria-label={`${open ? "Hide" : "View"} progress: ${lesson.title}`}
              >
                <span className="tabular-nums">{percent !== null ? `${percent}%` : "Items"}</span>
                <HugeiconsIcon icon={open ? ArrowUp01Icon : ArrowDown01Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />
              </Button>
            </CollapsibleTrigger>
          )}
        </div>

        {/* Inline progress bar + watch metrics */}
        {progress && status !== "locked" && (
          <div className="mt-2.5 space-y-1.5">
            {progress.total > 0 && (
              <Progress
                aria-label={`${lesson.title} completion`}
                value={(progress.completed / progress.total) * 100}
                aria-valuenow={percent ?? 0}
                aria-valuetext={count}
                className={cn(
                  "h-1.5",
                  node === "done" && "[&_[data-slot=progress-indicator]]:bg-primary",
                  node === "attention" && "[&_[data-slot=progress-indicator]]:bg-destructive",
                  node === "partial" && "[&_[data-slot=progress-indicator]]:bg-amber-500",
                )}
              />
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs tabular-nums text-muted-foreground">
              <span>{count}</span>
              {watchedSeconds > 0 && (
                <span>
                  {formatDuration(watchedSeconds)}
                  {durationSeconds > 0 ? ` / ${formatDuration(durationSeconds)}` : ""}
                  {watchPercent !== null && watchPercent < 100 ? ` (${watchPercent}%)` : " watched"}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Dated attendance, viewing and submission activity */}
        {children}

        {/* Expandable named materials breakdown */}
        {progress && status !== "locked" && (
          <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
            <div className="mt-3 rounded-lg bg-muted/40 p-3.5">
              <QueryContent query={materials} label="published materials" isEmpty={() => !progress.items.length} emptyTitle="No tracked learning items" loading={<MaterialSkeleton />}>
                {items => (
                  <div className="grid gap-4">
                    {groups.map(group => {
                      const rows = progress.items.flatMap(entry => {
                        const item = items.find(candidate => candidate.id === entry.itemId && candidate.kind === group.kind);
                        return item ? [{ ...entry, title: item.title }] : [];
                      });
                      return rows.length > 0 && (
                        <section key={group.kind} className="min-w-0 space-y-1.5" aria-label={group.title}>
                          <h4 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{group.title}</h4>
                          <ul className="space-y-1">
                            {rows.map(item => {
                              const watched = item.watchedSeconds ?? 0;
                              const itemPct = item.durationSeconds ? Math.min(99, Math.floor((watched / item.durationSeconds) * 100)) : null;
                              const barPct = item.completed ? 100 : itemPct ?? 0;
                              const state = item.completed
                                ? group.kind === "assessment" ? "Submitted" : "Completed"
                                : group.kind === "assessment" ? "Not submitted"
                                : watched > 0 ? (itemPct !== null ? `${itemPct}% watched` : "Started") : "Not started";
                              return (
                                <li key={item.itemId} className="space-y-1 py-1.5 text-sm">
                                  <div className="flex items-start gap-2">
                                    <HugeiconsIcon
                                      icon={item.completed ? Tick02Icon : group.icon}
                                      size={15}
                                      strokeWidth={1.5}
                                      className={cn("mt-0.5 shrink-0", item.completed ? "text-primary" : "text-muted-foreground")}
                                      aria-hidden="true"
                                    />
                                    <span dir="auto" className="min-w-0 flex-1 break-words text-[13px]">{item.title}</span>
                                    <span className={cn("max-w-28 shrink-0 text-right text-xs tabular-nums", item.completed ? "text-primary" : "text-muted-foreground")}>
                                      {state}
                                    </span>
                                  </div>
                                  {group.kind === "explanation" && (
                                    <div className="pl-6">
                                      <Progress
                                        value={barPct}
                                        className={cn(
                                          "h-1",
                                          item.completed && "[&_[data-slot=progress-indicator]]:bg-primary",
                                          !item.completed && barPct > 0 && "[&_[data-slot=progress-indicator]]:bg-amber-500",
                                        )}
                                      />
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </section>
                      );
                    })}
                    {progress.items.some(entry => !items.some(item => item.id === entry.itemId)) && (
                      <p role="status" className="text-xs text-muted-foreground">Published materials changed. Refresh the lesson list to update progress.</p>
                    )}
                  </div>
                )}
              </QueryContent>
            </div>
          </CollapsibleContent>
        )}
      </div>
    </Collapsible>
  );
}

/** Shaped like one group with one material row, the common case, so loading doesn't jump. */
function MaterialSkeleton() {
  return (
    <div className="space-y-2" aria-hidden="true">
      <Skeleton className="h-3 w-24" />
      <div className="flex items-center gap-2 py-1.5">
        <Skeleton className="size-4 shrink-0 rounded" />
        <Skeleton className="h-4 max-w-48 flex-1" />
        <Skeleton className="ml-auto h-3 w-16" />
      </div>
    </div>
  );
}
