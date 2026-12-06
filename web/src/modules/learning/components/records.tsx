import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { FloatingSheet, FloatingSheetClose, FloatingSheetContent, FloatingSheetHeader, FloatingSheetTitle } from "@/components/ui/floating-sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatAcademyDateTime } from "@/lib/academy-time";
import { studentAcademyPath } from "@/lib/routing";
import { StudentExamStatus } from "@/modules/exams/student/components/status";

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

/** Work to do, announced results and finalized attendance in one floating sheet, its tabs as the title like the staff student sheet. */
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
  return (
    <FloatingSheet open={open} onOpenChange={onOpenChange}>
      <FloatingSheetContent className="w-xl gap-0" showCloseButton={false} aria-describedby={undefined}>
        <Tabs value={tab} onValueChange={(value) => onTabChange(value as RecordsTab)} className="min-h-0 flex-1 gap-0">
          <FloatingSheetHeader className="shrink-0 flex-row items-center justify-between gap-3 border-b px-6 pt-3 pb-0">
            <FloatingSheetTitle className="sr-only">My records</FloatingSheetTitle>
            <TabsList variant="line" className="h-auto gap-5 p-0">
              <Trigger value="todo" count={todo.due.length + todo.upcoming.length}>To do</Trigger>
              <Trigger value="results" count={count(results)}>Results</Trigger>
              {attendance && <Trigger value="attendance" count={count(attendance)}>Attendance</Trigger>}
            </TabsList>
            <FloatingSheetClose asChild>
              <Button type="button" variant="ghost" size="icon-sm" className="mb-2" aria-label="Close">
                <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </FloatingSheetClose>
          </FloatingSheetHeader>
          <TabsContent value="todo" className="min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-5">
            {todo.due.length + todo.upcoming.length ? (
              <ul className="flex flex-col gap-2">
                {todo.due.map((item) => (
                  <ItemRow key={`a:${item.id}`} href={studentAcademyPath(item.academy.slug, `assignments/${item.id}`)} title={item.title} badge={<Badge variant={item.status.tone} className="ml-auto">{item.status.label}</Badge>}
                    meta={<><span>Assignment</span><span dir="auto">{item.academy.name}</span>{item.dueAt && <span>Due <time dateTime={item.dueAt}>{formatAcademyDateTime(item.dueAt)}</time></span>}</>} />
                ))}
                {todo.upcoming.map((item) => (
                  <ItemRow key={`e:${item.examId}`} href={studentAcademyPath(item.academy.slug, `exams/${item.examId}`)} title={item.title} badge={<span className="ml-auto"><StudentExamStatus action={item.action} /></span>}
                    meta={<><span>Exam</span><span dir="auto">{item.academy.name}</span>{item.opensAt && <span>Opens <time dateTime={item.opensAt}>{formatAcademyDateTime(item.opensAt)}</time></span>}</>} />
                ))}
              </ul>
            ) : <Empty className="min-h-40 rounded-lg border border-dashed py-8"><EmptyHeader><EmptyTitle className="text-sm font-medium">Nothing to do right now</EmptyTitle></EmptyHeader></Empty>}
          </TabsContent>
          <TabsContent value="results" className="min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-5">
            <Sections groups={results} empty="No results">
              {(item) => (
                <ItemRow key={`${item.kind}:${item.id}`} href={item.href} title={item.title}
                  badge={<span className="ml-auto shrink-0 font-heading text-lg font-semibold tabular-nums">{item.total}<span className="text-sm font-normal text-muted-foreground"> / {item.maxScore}</span></span>}
                  meta={<>
                    <span>{KIND[item.kind]}</span>
                    <span dir="auto">{item.academy.name}</span>
                    <span>Announced <time dateTime={item.publishedAt}>{formatAcademyDateTime(item.publishedAt)}</time></span>
                    {item.correctedAt && <Badge variant="secondary">Corrected <time dateTime={item.correctedAt}>{formatAcademyDateTime(item.correctedAt)}</time></Badge>}
                  </>}>
                  {item.feedback && <p className="whitespace-pre-line text-sm">{item.feedback}</p>}
                </ItemRow>
              )}
            </Sections>
          </TabsContent>
          {attendance && (
            <TabsContent value="attendance" className="min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-5">
              <Sections groups={attendance} empty="No attendance records">
                {(item) => (
                  <ItemRow key={item.sessionId} title={item.title} badge={<Badge variant={STATUS[item.status].tone} className="ml-auto">{STATUS[item.status].label}</Badge>}
                    meta={<>
                      <time dateTime={item.startedAt}>{formatAcademyDateTime(item.startedAt)}</time>
                      <span dir="auto">{item.academy.name}</span>
                      {!item.mandatory && <span>Optional</span>}
                      {item.origin === "unexpected" && <span>Another class</span>}
                    </>} />
                )}
              </Sections>
            </TabsContent>
          )}
        </Tabs>
      </FloatingSheetContent>
    </FloatingSheet>
  );
}

function Trigger({ value, count, children }: { value: RecordsTab; count: number; children: ReactNode }) {
  return (
    <TabsTrigger value={value} className="h-auto flex-none gap-2 rounded-none px-0 pt-1 pb-3 text-base font-semibold group-data-horizontal/tabs:after:bottom-[-1px]">
      {children}
      <Badge variant="secondary" className="tabular-nums">{count}</Badge>
    </TabsTrigger>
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
