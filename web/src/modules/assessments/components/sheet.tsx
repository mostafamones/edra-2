import { useEffect, useState, type MouseEvent } from "react";
import { useRouter } from "@/lib/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { DiscardDialog } from "@/components/shared/assessment/discard";
import { MarkingGuard, type MarkingRequest } from "@/components/shared/assessment/marking/guard";
import { inStudentList } from "@/components/shared/assessment/marking/sheet";
import { useLeaveSheets, useSheetGuard } from "@/components/shared/sheet-stack";
import { TabbedSheet, TabbedSheetPanel } from "@/components/shared/tabbed-sheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { AcademyEntry } from "@/modules/academies";
import { AssignmentMarking } from "@/modules/assignments";
import { ExamMarking } from "@/modules/exams";
import { useCanonicalHref } from "@/modules/navigation";
import { detailsPermissions, loadDetails, type AssessmentDetails } from "../details";
import { assessmentsRootKey } from "../queries";
import { TYPE_LABELS, TYPE_ROUTES, type AssessmentType } from "../types";
import type { SheetTab } from "./menu";
import { QuickEditForm, type EditStatus } from "./quick-form";
import { AssessmentSummary } from "./summary";

type Props = { academy: AcademyEntry; type: AssessmentType; id: string; tab: SheetTab; opener?: HTMLElement | null; onClose: () => void };

const TAB_LABELS: Record<SheetTab, string> = { edit: "Edit", summary: "Summary", mark: "Mark" };

const isArchived = (details: AssessmentDetails) => details.type === "assignment" ? details.value.state === "archived" : details.value.archivedAt !== null;

/** The owning type's marking flow, inline under the sheet's guard. */
function MarkTab({ academy, details, guard }: { academy: AcademyEntry; details: AssessmentDetails; guard: (action: () => void) => void }) {
  if (details.type === "assignment") return <AssignmentMarking assignment={details.value} embedded={guard} />;
  return <ExamMarking academy={academy} exam={details.value} embedded={guard} />;
}

/** An assessment's compact sheet: Summary, Edit and, where permitted, Mark. Opens from the list, the search menu's /mark and stacked references. */
export function AssessmentSheet(props: Props) {
  return <MarkingGuard>{(guard) => <Content {...props} guard={guard} />}</MarkingGuard>;
}

function Content({ academy, type, id, tab: initialTab, opener, onClose, guard }: Props & { guard: MarkingRequest }) {
  const [tab, setTab] = useState<SheetTab>(initialTab);
  // Mounted on first use, then kept so a student's unsaved marks survive switching tabs.
  const [markOpened, setMarkOpened] = useState(initialTab === "mark");
  const queryClient = useQueryClient();
  const href = useCanonicalHref();
  const router = useRouter();
  const [status, setStatus] = useState<EditStatus>({ dirty: false, busy: false, uncertain: false });
  // `resolve` answers a route change that would drop this sheet.
  const [leaving, setLeaving] = useState<{ href?: string; resolve?: (leave: boolean) => void } | null>(null);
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
  // shortcut: list rows don't carry assignment readiness, so the menu's Mark on an unready assignment lands on Summary; add `ready` to list_assessments to hide it there.
  const shownTab = archived || (tab === "mark" && details.isSuccess && !canMark) ? "summary" : tab;
  // Kept while loading if asked for: without it, the dialog's first focus lands on Edit, which selects it.
  const showMark = canMark || (details.isPending && tab === "mark");
  const route = `/app/${TYPE_ROUTES[type]}/${id}`;
  const fullEditor = href(`${route}/edit`);
  /** Marks saved here change the list's counts and the summary. */
  function refreshList() {
    if (markOpened) void queryClient.invalidateQueries({ queryKey: assessmentsRootKey(academy.id) });
  }
  function close() {
    refreshList();
    onClose();
  }
  function changeTab(value: SheetTab) {
    if (value === "mark") setMarkOpened(true);
    if (value === "summary" && markOpened) void queryClient.invalidateQueries({ queryKey: [...assessmentsRootKey(academy.id), "summary"] });
    setTab(value);
  }
  function leave(destination?: string) {
    // The stack's route guard asks once, through `useSheetGuard` below.
    if (destination && leaveSheets) { leaveSheets(destination, close); return; }
    guard(() => {
      if (status.busy) return;
      if (status.dirty || status.uncertain) { setLeaving({ href: destination }); return; }
      close();
      if (destination) router.push(destination);
    });
  }
  function openFullEditor(event: MouseEvent<HTMLAnchorElement>) { event.preventDefault(); leave(fullEditor); }

  // A route change drops this sheet: marks, then the quick edit, get the same save/discard/busy/uncertain answers as closing.
  useSheetGuard(markOpened || status.dirty || status.busy || status.uncertain ? () => new Promise<boolean>((resolve) => guard(() => {
    if (status.busy) { resolve(false); return; }
    if (status.dirty || status.uncertain) { setLeaving({ resolve }); return; }
    refreshList();
    resolve(true);
  }, () => resolve(false))) : null);

  useEffect(() => {
    if (!status.dirty && !status.busy && !status.uncertain) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [status]);

  const tabs = (["edit", "summary", ...(showMark ? ["mark"] as const : [])] as const).map((value) => ({ value, label: TAB_LABELS[value], disabled: value !== "summary" && archived }));

  return (
    <>
      <TabbedSheet title={details.data?.value.title || TYPE_LABELS[type]} tabs={tabs} tab={shownTab} onTabChange={changeTab} opener={opener} className="w-2xl"
        onOpenChange={(open) => { if (!open) leave(); }}
        contentProps={{
          onInteractOutside: (event) => { if (inStudentList(event.target)) event.preventDefault(); },
          onOpenAutoFocus: (event) => {
            // Mark has no tab until it's confirmed ready; first focus would land on Edit, which selects it.
            if (tab === "mark") { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }
          },
        }}>
        {details.isPending || details.isError ? (
          <>
            {details.isPending ? <div role="status" aria-label="Loading assessment details" className="space-y-4 p-4"><Skeleton className="h-10" /><Skeleton className="h-32" /></div>
              : <div className="flex flex-col gap-3 p-4"><p role="alert">Couldn’t load assessment details.</p><Button variant="outline" onClick={() => void details.refetch()}>Retry</Button></div>}
            <div className="mt-auto flex justify-end px-6 py-4"><Button variant="outline" onClick={() => leave()}>Cancel</Button></div>
          </>
        ) : (
          <>
            {/* They stay mounted so a draft survives switching tabs. */}
            <TabbedSheetPanel value="edit" keepMounted className="flex flex-col overflow-y-visible p-0">
              {!archived && <QuickEditForm academy={academy} initial={details.data} onStatus={setStatus} onCancel={() => leave()} onSaved={() => guard(close)} fullEditor={fullEditor} onOpenEditor={openFullEditor} />}
            </TabbedSheetPanel>
            <TabbedSheetPanel value="summary" keepMounted className="p-0">
              <AssessmentSummary academyId={academy.id} details={details.data} onViewStudents={() => leave(href(route))} />
            </TabbedSheetPanel>
            {canMark && (
              <TabbedSheetPanel value="mark" keepMounted className="flex flex-col overflow-y-visible p-0">
                {markOpened && <MarkTab academy={academy} details={details.data} guard={guard} />}
              </TabbedSheetPanel>
            )}
          </>
        )}
      </TabbedSheet>
      <DiscardDialog noun={type} open={leaving !== null} onOpenChange={(open) => { if (!open) { leaving?.resolve?.(false); setLeaving(null); } }} uncertain={status.uncertain}
        onDiscard={async () => {
          const current = leaving;
          setLeaving(null);
          if (current?.resolve) { refreshList(); current.resolve(true); return; }
          close();
          if (current?.href) router.push(current.href);
        }} />
    </>
  );
}
