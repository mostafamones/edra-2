import { useState } from "react";
import { useRouter } from "@/lib/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { MarkingGuard, type MarkingRequest } from "@/components/shared/assessment/marking/guard";
import { inStudentList } from "@/components/shared/assessment/marking/sheet";
import { useLeaveSheets, useSheetGuard } from "@/components/shared/sheet-stack";
import { TabbedSheet, TabbedSheetPanel } from "@/components/shared/tabbed-sheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { AcademyEntry } from "@/modules/academies";
import { AssignmentScoring, AssignmentMarking, AssignmentStudents, type MarkFocus } from "@/modules/assignments";
import { ExamScoring, ExamMarking, ExamStudents, examPermissions } from "@/modules/exams";
import { useCanonicalHref } from "@/modules/navigation";
import { detailsPermissions, loadDetails, type AssessmentDetails } from "../details";
import { assessmentsRootKey } from "../queries";
import { TYPE_LABELS, TYPE_ROUTES, type AssessmentType } from "../types";
import type { SheetTab } from "./menu";
import { AssessmentQuestions } from "./questions";
import { AssessmentSummary } from "./summary";

type Props = { academy: AcademyEntry; type: AssessmentType; id: string; tab: SheetTab; partId?: string; focus?: MarkFocus; opener?: HTMLElement | null; onClose: () => void };

const TAB_LABELS: Record<SheetTab, string> = { summary: "Overview", questions: "Questions", students: "Students", mark: "Mark" };

const isArchived = (details: AssessmentDetails) => details.type === "assignment" ? details.value.state === "archived" : details.value.archivedAt !== null;

/** The owning type's marking flow, inline under the sheet's guard. */
function MarkTab({ academy, details, guard }: { academy: AcademyEntry; details: AssessmentDetails; guard: (action: () => void) => void }) {
  if (details.type === "assignment") return <AssignmentMarking assignment={details.value} embedded={guard} />;
  return <ExamMarking academy={academy} exam={details.value} embedded={guard} />;
}

/** An assessment's compact sheet: Overview, Questions, Students and, where permitted, Mark. Opens from the list, the search menu's /mark and stacked references. */
export function AssessmentSheet(props: Props) {
  return <MarkingGuard>{(guard) => <Content {...props} guard={guard} />}</MarkingGuard>;
}

function Content({ academy, type, id, tab: initialTab, partId: initialPart, focus: initialFocus, opener, onClose, guard }: Props & { guard: MarkingRequest }) {
  const [partId, setPartId] = useState(initialPart);
  const [focus, setFocus] = useState(initialFocus ?? null);
  const [studentsOpened, setStudentsOpened] = useState(initialTab === "students");
  const [overviewOpened, setOverviewOpened] = useState(initialTab === "summary");
  const [tab, setTab] = useState<SheetTab>(initialTab);
  // Mounted on first use, then kept so a student's unsaved marks survive switching tabs.
  const [markOpened, setMarkOpened] = useState(initialTab === "mark");
  const queryClient = useQueryClient();
  const href = useCanonicalHref();
  const router = useRouter();
  const leaveSheets = useLeaveSheets();
  const details = useQuery({
    queryKey: ["assessment-sheet", academy.id, type, id],
    queryFn: () => loadDetails(academy.id, type, id),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const archived = details.data !== undefined && isArchived(details.data);
  const canMark = details.data !== undefined && !archived && detailsPermissions(academy.role, details.data).mark;
  // shortcut: list rows don't carry assignment readiness, so the menu's Mark on an unready assignment lands on Overview; add `ready` to list_assessments to hide it there.
  const shownTab = (tab === "mark" && details.isSuccess && !canMark) ? "summary" : tab;

  const showMark = canMark || (details.isPending && tab === "mark");
  const route = `/app/${TYPE_ROUTES[type]}/${id}`;
  /** Marks saved here change the list's counts and the summary. */
  function refreshList() {
    if (markOpened || studentsOpened) void queryClient.invalidateQueries({ queryKey: assessmentsRootKey(academy.id) });
  }
  function close() {
    refreshList();
    onClose();
  }
  function changeTab(value: SheetTab) {
    if (value === "students") setStudentsOpened(true);
    if (value === "summary") setOverviewOpened(true);
    if (value === "mark") setMarkOpened(true);
    setTab(value);
  }
  function leave(destination?: string) {
    // The stack's route guard asks once, through `useSheetGuard` below.
    if (destination && leaveSheets) { leaveSheets(destination, close); return; }
    guard(() => {
      close();
      if (destination) router.push(destination);
    });
  }

  useSheetGuard(markOpened ? () => new Promise<boolean>((resolve) => guard(() => {
    refreshList();
    resolve(true);
  }, () => resolve(false))) : null);

  const openEditor = (questionId: string) => leave(href(`${route}/edit`) + "?question=" + encodeURIComponent(questionId));
  const questions = details.data && <AssessmentQuestions details={details.data} partId={partId} onPart={setPartId} />;
  const tabs = (["summary", "questions", "students", ...(showMark ? ["mark"] as const : [])] as const).map((value) => ({ value, label: TAB_LABELS[value] }));

  return (
    <TabbedSheet title={details.data?.value.title || TYPE_LABELS[type]} tabs={tabs} tab={shownTab} onTabChange={changeTab} opener={opener} className="w-3xl"
      onOpenChange={(open) => { if (!open) leave(); }}
      contentProps={{
        onInteractOutside: (event) => { if (inStudentList(event.target)) event.preventDefault(); },
        onOpenAutoFocus: (event) => {
          // Keep the requested tab while permissions resolve.
          if (tab !== "summary") { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }
        },
      }}>
      {details.isPending || details.isError ? (
        <>
          {details.isPending ? <div role="status" aria-label="Loading assessment details" className="space-y-4 px-6 py-4"><Skeleton className="h-10" /><Skeleton className="h-32" /></div>
            : <div className="flex flex-col gap-3 px-6 py-4"><p role="alert">Couldn’t load assessment details.</p><Button variant="outline" onClick={() => void details.refetch()}>Retry</Button></div>}
          <div className="mt-auto flex justify-end px-6 py-4"><Button variant="outline" onClick={() => leave()}>Cancel</Button></div>
        </>
      ) : (
        <>
          <TabbedSheetPanel value="summary" keepMounted>
            {(overviewOpened || shownTab === "summary") && (
              <AssessmentSummary academyId={academy.id} details={details.data} fullPage={href(route)}
                onOpenPage={event => { event.preventDefault(); leave(href(route)); }}
                onQuestions={id => { setPartId(id); changeTab("questions"); }}
                onViewStudents={() => { setFocus(null); changeTab("students"); }} />
            )}
          </TabbedSheetPanel>
          <TabbedSheetPanel value="questions" className="flex min-h-0 flex-col overflow-hidden p-0">
            {details.data.type === "assignment"
              ? <AssignmentScoring role={academy.role} assignment={details.data.value} openEditor={openEditor}>{questions}</AssignmentScoring>
              : <ExamScoring role={academy.role} exam={details.data.value} openEditor={openEditor}>{questions}</ExamScoring>}
          </TabbedSheetPanel>
          <TabbedSheetPanel value="students" keepMounted className="min-w-0">
            {studentsOpened && (details.data.type === "assignment"
              ? <AssignmentStudents academy={academy} assignment={details.data.value} focus={focus} onFocusChange={setFocus} />
              : <ExamStudents academy={academy} exam={details.data.value} permissions={examPermissions(academy.role, details.data.value)} />)}
          </TabbedSheetPanel>
          {canMark && (
            <TabbedSheetPanel value="mark" keepMounted className="flex flex-col overflow-hidden px-2 py-0">
              {markOpened && <MarkTab academy={academy} details={details.data} guard={guard} />}
            </TabbedSheetPanel>
          )}
        </>
      )}
    </TabbedSheet>
  );
}
