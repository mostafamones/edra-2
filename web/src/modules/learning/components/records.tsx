import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon } from "@hugeicons/core-free-icons";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { TabbedSheet, TabbedSheetPanel } from "@/components/shared/tabbed-sheet";
import { TapTooltip } from "@/components/shared/tap-tooltip";
import { TYPE_ICONS } from "@/components/shared/student-overview/results-card";
import { studentAcademyPath } from "@/lib/routing";
import { StudentExamStatus } from "@/modules/exams/student/components/status";

import { timeAgo } from "../ago";
import type { LearningHomeData } from "../server";
import { ItemRow } from "./section";

export type RecordsTab = "todo" | "results" | "attendance";

const KIND = { assignment: "Assignment", exam: "Exam" } as const;
const STATUS = {
  present: { label: "Present", tone: "default" },
  late: { label: "Late", tone: "secondary" },
  absent: { label: "Absent", tone: "destructive" },
  excused: { label: "Excused", tone: "outline" },
} as const;

/** One academy's records; `items` is null when that academy could not be read. */
export type Groups<T> = { academy: { id: string; name: string }; items: T[] | null }[];
type ResultItem = LearningHomeData["results"][number];
type AttendanceItem = LearningHomeData["attendance"][number];

/** Work to do, announced results and finalized attendance in the shared tabbed sheet, as the staff entity sheets use. */
export function RecordsSheet({ todo, results, attendance, tab, onTabChange, open, onOpenChange }: {
  todo: { due: LearningHomeData["due"]; upcoming: LearningHomeData["upcoming"] };
  results: Groups<ResultItem>;
  /** null when no academy in view is in person. */
  attendance: Groups<AttendanceItem> | null;
  tab: RecordsTab;
  onTabChange: (tab: RecordsTab) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const count = (groups: Groups<unknown>) => groups.reduce((sum, group) => sum + (group.items?.length ?? 0), 0);
  const tabs = [
    { value: "todo" as const, label: "To do", count: todo.due.length + todo.upcoming.length },
    { value: "results" as const, label: "Results", count: count(results) },
    ...(attendance ? [{ value: "attendance" as const, label: "Attendance", count: count(attendance) }] : []),
  ];
  return (
    <TabbedSheet title="My records" tabs={tabs} tab={tab} onTabChange={onTabChange} open={open} onOpenChange={onOpenChange}>
          <TabbedSheetPanel value="todo">
            {todo.due.length + todo.upcoming.length ? (
              <ul className="flex flex-col gap-2">
                {todo.due.map((item) => (
                  <ItemRow key={`a:${item.id}`} href={studentAcademyPath(item.academy.slug, `assignments/${item.id}`)} title={item.title} badge={<Badge variant={item.status.tone} className="ml-auto">{item.status.label}</Badge>}
                    icon={<Kind kind="assignment" />} meta={<><AcademyBadge name={item.academy.name} />{item.dueAt && <When label="Due" iso={item.dueAt} />}</>} />
                ))}
                {todo.upcoming.map((item) => (
                  <ItemRow key={`e:${item.examId}`} href={studentAcademyPath(item.academy.slug, `exams/${item.examId}`)} title={item.title} badge={<span className="ml-auto"><StudentExamStatus action={item.action} /></span>}
                    icon={<Kind kind="exam" />} meta={<><AcademyBadge name={item.academy.name} />{item.opensAt && <When label="Opens" iso={item.opensAt} />}</>} />
                ))}
              </ul>
            ) : <Empty className="min-h-40 rounded-lg border border-dashed py-8"><EmptyHeader><EmptyTitle className="text-sm font-medium">Nothing to do right now</EmptyTitle></EmptyHeader></Empty>}
          </TabbedSheetPanel>
          <TabbedSheetPanel value="results">
            <Sections groups={results} empty="No results">
              {(item) => (
                <ItemRow key={`${item.kind}:${item.id}`} href={item.href} title={item.title} icon={<Kind kind={item.kind} />}
                  badge={<span className="ml-auto shrink-0 font-heading text-lg font-semibold tabular-nums">{item.total}<span className="text-sm font-normal text-muted-foreground"> / {item.maxScore}</span></span>}
                  meta={<>
                    <AcademyBadge name={item.academy.name} />
                    <When label="Announced" iso={item.publishedAt} />
                    {item.correctedAt && <When label="Corrected" iso={item.correctedAt} />}
                  </>}>
                  {item.feedback && <p className="whitespace-pre-line text-sm">{item.feedback}</p>}
                </ItemRow>
              )}
            </Sections>
          </TabbedSheetPanel>
          {attendance && (
            <TabbedSheetPanel value="attendance">
              <Sections groups={attendance} empty="No attendance records">
                {(item) => (
                  <ItemRow key={item.sessionId} title={item.title} badge={<Badge variant={STATUS[item.status].tone} className="ml-auto">{STATUS[item.status].label}</Badge>}
                    meta={<>
                      <AcademyBadge name={item.academy.name} />
                      <When label="Session" iso={item.startedAt} />
                      {!item.mandatory && <span>Optional</span>}
                      {item.origin === "unexpected" && <span>Another class</span>}
                    </>} />
                )}
              </Sections>
            </TabbedSheetPanel>
          )}
    </TabbedSheet>
  );
}

/** One list per academy; each row names its academy, and an unreadable academy shows an alert in its place. */
function Sections<T>({ groups, empty, children }: { groups: Groups<T>; empty: string; children: (item: T) => ReactNode }) {
  const shown = groups.filter((group) => group.items === null || group.items.length > 0);
  if (!shown.length) return <Empty className="min-h-40 rounded-lg border border-dashed py-8"><EmptyHeader><EmptyTitle className="text-sm font-medium">{empty}</EmptyTitle></EmptyHeader></Empty>;
  return (
    <div className="flex flex-col gap-5">
      {shown.map(({ academy, items }) => (
        <section key={academy.id} aria-label={academy.name} className="flex flex-col gap-2">
          {items === null
            ? <Alert><AlertTitle>{academy.name} could not be loaded.</AlertTitle></Alert>
            : <ul className="flex flex-col gap-2">{items.map(children)}</ul>}
        </section>
      ))}
    </div>
  );
}

// Meta sits above the row's full-card link overlay so its tooltips can open.
const above = "relative z-10";

/** The assessment type as a large leading tile; the tooltip and screen readers name it. */
function Kind({ kind }: { kind: keyof typeof KIND }) {
  return (
    <TapTooltip content={KIND[kind]}>
      <span tabIndex={0} className={`${above} grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring`}>
        <HugeiconsIcon icon={TYPE_ICONS[kind]} strokeWidth={1.5} className="size-5" aria-hidden="true" />
        <span className="sr-only">{KIND[kind]}</span>
      </span>
    </TapTooltip>
  );
}

function AcademyBadge({ name }: { name: string }) {
  return <Badge variant="secondary" dir="auto" className="text-muted-foreground">{name}</Badge>;
}

/** How long ago (or until) a date, with a calendar icon; the tooltip says what the date is, such as "Announced". */
function When({ label, iso }: { label: string; iso: string }) {
  return (
    <TapTooltip content={label}>
      <span tabIndex={0} className={`${above} inline-flex items-center gap-1 rounded tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring`}>
        <HugeiconsIcon icon={Calendar03Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />
        <span className="sr-only">{label} </span>
        <time dateTime={iso}>{timeAgo(iso)}</time>
      </span>
    </TapTooltip>
  );
}
