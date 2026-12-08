import Link from "@/components/shared/link";
import { useSheetLink } from "@/components/shared/sheet-stack";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { BookOpen01Icon, LockKeyIcon, Task01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { QueryContent } from "@/components/shared/query-content";
import { loadStaffLessonMaterials } from "@/modules/content";
import { formatAcademyLong } from "@/lib/academy-time";
import type { StudentLesson } from "../overview";

const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" });
const labels = { active: "Available", locked: "Locked", expired: "Expired", revoked: "Revoked" };
const groups = [
  { kind: "explanation", title: "Explanation videos", icon: BookOpen01Icon },
  { kind: "assessment", title: "Assessments", icon: Task01Icon },
];

/** One lesson's access and progress as a card in the student Progress tab; its materials load on first expansion. `status` and `children` add the lesson's outcome and dated events. */
export function StudentLessonItem({ lesson, academyId, base, status: outcome, children }: {
  lesson: Omit<StudentLesson, "progress"> & { progress: StudentLesson["progress"] | null };
  academyId: string;
  base: string;
  status?: ReactNode;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const sheetLink = useSheetLink();
  const materials = useQuery({ queryKey: ["content", academyId, "lesson", lesson.id, "published-materials"], queryFn: ({ signal }) => loadStaffLessonMaterials(academyId, lesson.id, signal), enabled: open, staleTime: 60_000 });
  const { status, expiresAt } = lesson.access;
  const progress = lesson.progress;
  const completed = Boolean(progress && progress.total > 0 && progress.completed === progress.total);
  const count = !progress ? "" : progress.total ? `${progress.completed} / ${progress.total} completed` : "No tracked items";

  // Gap, not space-y: the closed content stays as a hidden last child, and space-y would leave a margin under the bar.
  return <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-3 rounded-xl border bg-muted/20 p-4">
    <div className={`flex justify-between gap-3 ${status === "locked" ? "items-center" : "items-start"}`}>
      <div className="flex min-w-0 items-center gap-2.5">
        <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted ${completed ? "text-chart-2" : "text-muted-foreground"}`}>
          <HugeiconsIcon icon={completed ? Tick02Icon : status === "locked" ? LockKeyIcon : BookOpen01Icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
        </span>
        <h3 className="min-w-0 font-sans text-sm font-semibold"><Link dir="auto" className="break-words rounded hover:underline focus-visible:ring-2 focus-visible:ring-ring" href={`${base}/content/${lesson.id}`} onClick={sheetLink({ kind: "lesson", lessonId: lesson.id })}>{lesson.title}</Link></h3>
      </div>
      {/* The badge carries the access date, so the card needs no separate access line. */}
      <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
        {outcome}
        <Badge variant="secondary" className={`${status === "active" ? "text-chart-2" : status === "expired" || status === "revoked" ? "text-destructive" : ""}`}>
          {expiresAt ? <time dateTime={expiresAt} title={formatAcademyLong(expiresAt)}>{status === "expired" ? "Expired " : `${labels[status]} until `}{date.format(new Date(expiresAt))}</time> : labels[status]}
        </Badge>
      </div>
    </div>
    {/* A locked lesson hasn't been opened to the student, so there is no progress to show. */}
    {children}
    {progress && status !== "locked" && <>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs tabular-nums text-muted-foreground">{count}</p>
          <CollapsibleTrigger asChild><Button variant="ghost" size="xs" className="-mr-1.5 text-muted-foreground" aria-label={`${open ? "Hide" : "View"} progress: ${lesson.title}`}>{open ? "Hide progress" : "View progress"}</Button></CollapsibleTrigger>
        </div>
        {progress.total > 0 && <Progress aria-label={`${lesson.title} completion`} value={progress.completed / progress.total * 100} aria-valuenow={Math.round(progress.completed / progress.total * 100)} aria-valuetext={count} className="h-1.5" />}
      </div>
      <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
        <div className="rounded-lg bg-background/60 p-4">
          <QueryContent query={materials} label="published materials" isEmpty={() => !progress.items.length} emptyTitle="No tracked learning items" loading={<MaterialSkeleton />}>
            {items => <div className="grid gap-5">{groups.map(group => {
              const rows = progress.items.flatMap(progress => {
                const item = items.find(item => item.id === progress.itemId && item.kind === group.kind);
                return item ? [{ ...progress, title: item.title }] : [];
              });
              return rows.length > 0 && <section key={group.kind} className="min-w-0 space-y-2" aria-label={group.title}><h4 className="text-xs text-muted-foreground">{group.title}</h4><ul className="space-y-1">{rows.map(item => {
                const watched = item.watchedSeconds ?? 0;
                const percent = item.durationSeconds ? Math.min(99, Math.floor(watched / item.durationSeconds * 100)) : null;
                const state = item.completed ? group.kind === "assessment" ? "Submitted" : "Completed" : group.kind === "assessment" ? "Not submitted" : watched > 0 ? percent !== null ? `${percent}% watched` : "Started" : "Not started";
                return <li key={item.itemId} className="flex items-start gap-2 py-2 text-sm"><HugeiconsIcon icon={item.completed ? Tick02Icon : group.icon} size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" /><span dir="auto" className="min-w-0 flex-1 break-words">{item.title}</span><span className={`max-w-28 shrink-0 text-right text-xs ${item.completed ? "text-chart-2" : "text-muted-foreground"}`}>{state}</span></li>;
              })}</ul></section>;
            })}
            {progress.items.some(progress => !items.some(item => item.id === progress.itemId)) && <p role="status" className="text-sm text-muted-foreground">Published materials changed. Refresh the lesson list to update progress.</p>}</div>}
          </QueryContent>
        </div>
      </CollapsibleContent>
    </>}
  </Collapsible>;
}

/** Shaped like one group with one material row, the common case, so loading doesn't jump. */
function MaterialSkeleton() {
  return <div className="space-y-2" aria-hidden="true"><Skeleton className="h-3 w-24" /><div className="flex items-center gap-2 py-2"><Skeleton className="size-4 shrink-0 rounded" /><Skeleton className="h-4 max-w-48 flex-1" /><Skeleton className="ml-auto h-3 w-16" /></div></div>;
}
