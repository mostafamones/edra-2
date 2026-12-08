import type { UseQueryResult } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Books01Icon, IdentityCardIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { QueryContent } from "@/components/shared/query-content";
import { learningSnapshot, type StudentLearningData } from "../overview";
import type { StudentRecord } from "../types";

function formatDuration(seconds: number): string {
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

const ACCESS_ROWS = [
  { key: "active", label: "Available", dot: "bg-[var(--chart-2)]" },
  { key: "expired", label: "Expired", dot: "bg-amber-500" },
  { key: "locked", label: "Locked", dot: "bg-muted-foreground/40" },
  { key: "revoked", label: "Revoked", dot: "bg-destructive" },
] as const;

/** Right-rail breakdown of lesson access states, video watch time, and student code status. */
export function StudentLearningSnapshot({
  student,
  learning,
  codesEnabled,
  studentCode,
  onManageCode,
  onViewProgress,
}: {
  student: StudentRecord;
  learning: UseQueryResult<StudentLearningData, Error>;
  codesEnabled: boolean;
  studentCode?: string | null;
  onManageCode?: () => void;
  onViewProgress: () => void;
}) {
  const snapshot = learning.data ? learningSnapshot(learning.data) : null;
  const accessTotal = snapshot ? snapshot.loaded : 0;

  return (
    <Card aria-labelledby="student-snapshot-heading" className="min-h-0 min-w-0 flex-1 gap-0 rounded-xl py-0">
      <div className="flex items-center justify-between gap-2 border-b px-5 py-4">
        <h2 id="student-snapshot-heading" className="font-heading text-base font-semibold">Learning snapshot</h2>
        <Button variant="outline" size="sm" onClick={onViewProgress}>
          Progress
          <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col justify-between">
        <div className="min-h-0 space-y-4 overflow-y-auto p-5">
          <QueryContent
            query={learning}
            label="learning snapshot"
            isEmpty={data => !data.total}
            emptyTitle="No published lessons for this placement"
          >
            {() => snapshot && (
              <>
                {accessTotal > 0 ? (
                  <div className="space-y-2.5">
                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label={ACCESS_ROWS.map(row => `${row.label}: ${snapshot.access[row.key]}`).join(", ")}>
                      {ACCESS_ROWS.map(row => {
                        const count = snapshot.access[row.key];
                        if (!count) return null;
                        return (
                          <span
                            key={row.key}
                            className={`h-full ${row.dot}`}
                            style={{ width: `${(count / accessTotal) * 100}%` }}
                          />
                        );
                      })}
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                      {ACCESS_ROWS.filter(row => row.key !== "revoked" || snapshot.access.revoked > 0).map(row => (
                        <div key={row.key} className="flex items-center justify-between gap-2">
                          <dt className="flex items-center gap-1.5 text-muted-foreground">
                            <span className={`size-2 rounded-full ${row.dot}`} aria-hidden="true" />
                            {row.label}
                          </dt>
                          <dd className="font-medium tabular-nums">{snapshot.access[row.key]}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <HugeiconsIcon icon={Books01Icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
                    <span>No lessons on this page</span>
                  </div>
                )}

                <dl className="divide-y border-t text-xs">
                  <div className="flex items-center justify-between gap-2 py-2.5">
                    <dt className="text-muted-foreground">Lessons started</dt>
                    <dd className="font-medium tabular-nums">{snapshot.started} of {snapshot.total}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-2.5">
                    <dt className="text-muted-foreground">Tracked items{snapshot.total > snapshot.loaded ? " (loaded)" : ""}</dt>
                    <dd className="font-medium tabular-nums">{snapshot.items.completed} of {snapshot.items.total}</dd>
                  </div>
                  {(snapshot.watch.durationSeconds > 0 || snapshot.watch.watchedSeconds > 0) && (
                    <div className="flex items-center justify-between gap-2 py-2.5">
                      <dt className="text-muted-foreground">Video watch time</dt>
                      <dd className="font-medium tabular-nums">
                        {formatDuration(snapshot.watch.watchedSeconds)}
                        {snapshot.watch.durationSeconds > 0 && (
                          <span className="text-muted-foreground"> / {formatDuration(snapshot.watch.durationSeconds)}</span>
                        )}
                      </dd>
                    </div>
                  )}
                </dl>

                {snapshot.total > snapshot.loaded && (
                  <p className="text-xs text-muted-foreground">Access counts reflect the {snapshot.loaded} latest lessons</p>
                )}
              </>
            )}
          </QueryContent>
        </div>

        <div className="border-t bg-muted/20 px-5 py-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-muted-foreground">Online account</span>
            <span className={`font-medium ${student.onlineAccount === "suspended" ? "text-destructive" : student.onlineAccount === "connected" ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}>
              {{ connected: "Connected", suspended: "Suspended", not_connected: "Not connected" }[student.onlineAccount]}
            </span>
          </div>
          {codesEnabled && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <HugeiconsIcon icon={IdentityCardIcon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />
                Student code
              </span>
              <span className="flex items-center gap-2">
                <span dir="ltr" className={studentCode ? "font-mono font-semibold" : "text-muted-foreground"}>
                  {studentCode ?? "Not assigned"}
                </span>
                {onManageCode && (
                  <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={onManageCode}>
                    {studentCode ? "Change" : "Assign"}
                  </Button>
                )}
              </span>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
