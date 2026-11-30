import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { IdentityCardIcon, PencilEdit02Icon, UserBlock01Icon, UserCheck01Icon, ViewIcon } from "@hugeicons/core-free-icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { LateSkeleton } from "@/components/shared/late-skeleton";
import { useBreadcrumbTitle } from "@/components/shared/breadcrumb-title";
import { rise } from "@/lib/rise";
import { AcademyGate } from "@/modules/auth";
import { useCanonicalHref } from "@/modules/navigation";
import { loadStructure, structureQueryKey, loadGroups, groupListQueryKey } from "@/modules/groups";
import type { AcademyEntry } from "@/modules/academies";
import { fetchStudentCodes, studentCodeQueryKeys } from "../../codes/queries";
import { useStudentCodeSettings } from "../../codes/use-settings";
import { StudentCodeDialog } from "../../codes/components/dialog";
import { fetchStudentRecord, studentRecordQueryKey, StudentRequestError } from "../queries";
import { studentAssessmentOptions, studentAttendanceOptions, studentLearningOptions } from "../overview";
import { PARTICIPATION_LABELS } from "../validation";
import { canManageStudentSuspension } from "../permissions";
import { useStudentSuspension, type SuspensionRequest } from "../use-suspension";
import { StudentFacts } from "./facts";
import { StudentStats } from "./stats";
import { StudentAttention } from "./attention";
import { StudentLearningSnapshot } from "./learning-snapshot";
import { StudentRecordLabels } from "./record-labels";
import { StudentEditSheet } from "./edit-sheet";
import { StudentAttendance } from "./attendance";
import { StudentLearning } from "./learning";
import { StudentAssessments } from "./assessments";
import { SuspensionDialog } from "./suspension-dialog";
import { SuspensionStatus } from "./suspension-status";
import { AccountDot } from "./table/account-dot";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase();

export function StudentDetailsPage({ recordId, returnQuery = "" }: { recordId: string; returnQuery?: string }) {
  return <AcademyGate>{academy => <Details key={`${academy.id}:${recordId}`} academy={academy} recordId={recordId} returnQuery={returnQuery} />}</AcademyGate>;
}

function Details({ academy, recordId, returnQuery }: { academy: AcademyEntry; recordId: string; returnQuery: string }) {
  const href = useCanonicalHref();
  const [editing, setEditing] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [suspension, setSuspension] = useState<SuspensionRequest | null>(null);
  const suspensionWrites = useStudentSuspension(academy.id, { reopen: setSuspension });
  const canSuspend = canManageStudentSuspension(academy.role);
  const record = useQuery({ queryKey: studentRecordQueryKey(academy.id, recordId), queryFn: ({ signal }) => fetchStudentRecord(academy.id, recordId, signal) });
  const student = record.data;
  const physical = student?.participationType === "in_person";
  const structure = useQuery({ queryKey: structureQueryKey(academy.id), queryFn: () => loadStructure(academy.id) });
  const hasGroup = physical && Boolean(student?.primaryGroupId);
  const groups = useQuery({ queryKey: groupListQueryKey(academy.id, false), queryFn: () => loadGroups(academy.id), enabled: hasGroup });
  const archivedGroups = useQuery({ queryKey: groupListQueryKey(academy.id, true), queryFn: () => loadGroups(academy.id, { archived: true }), enabled: hasGroup });
  const placement = student ? [student.academicYearId, student.levelId, student.trackId ?? "", student.participationType, student.archivedAt ?? "", student.onlineAccount].join(":") : "";
  const learning = useQuery({ ...studentLearningOptions(academy.id, recordId, 0, placement), enabled: Boolean(student) });
  const attendance = useQuery({ ...studentAttendanceOptions(academy.id, student?.academicYearId ?? "", recordId), enabled: physical });
  const assessments = useQuery({ ...studentAssessmentOptions(academy.id, recordId), enabled: Boolean(student) });
  const codesEnabled = useStudentCodeSettings(academy.id).data?.enabled ?? false;
  const codes = useQuery({
    queryKey: [...studentCodeQueryKeys.listCodes(academy.id), [recordId]],
    queryFn: ({ signal }) => fetchStudentCodes(academy.id, [recordId], signal),
    enabled: codesEnabled && Boolean(student),
  });
  const studentCode = codes.data?.[recordId] ?? null;

  const returnParams = new URLSearchParams(returnQuery);
  returnParams.delete("record");
  useBreadcrumbTitle(student?.fullName ?? "Student", { label: "Students", href: href(`/app/students${returnParams.size ? `?${returnParams}` : ""}`) });
  const track = structure.data?.historicalTracks.find(item => item.id === student?.trackId);
  const group = [...(groups.data?.groups ?? []), ...(archivedGroups.data?.groups ?? [])].find(item => item.id === student?.primaryGroupId);
  const base = href("/app");

  const openSuspension = canSuspend && student
    ? (suspend: boolean) => setSuspension({
      suspend,
      name: student.fullName,
      targets: [{ recordId: student.id, revision: student.suspensionRevision, suspended: student.manuallySuspended, archived: Boolean(student.archivedAt) }],
    })
    : undefined;

  return (
    <article className="page-shell py-[var(--page-padding-x)]" aria-label="Student record">
      <div className="relative flex flex-col gap-(--page-section-gap)">
        <LateSkeleton pending={record.isPending && !record.isError} skeleton={<DetailsSkeleton />} />
        {record.isPending && !record.isError && <span role="status" className="sr-only">Loading student…</span>}
        {record.isError && (
          <div role="alert" className="space-y-3">
            <p>{record.error instanceof StudentRequestError && record.error.status === 404 ? "Student not found" : "Couldn’t refresh student"}</p>
            <Button variant="outline" onClick={() => void record.refetch()}>Retry</Button>
          </div>
        )}
        {student && (
          <>
            <header className="rise-in flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3.5">
                <Avatar className="size-11 shrink-0">
                  <AvatarFallback className="font-heading text-sm font-semibold text-foreground">{initials(student.fullName)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 dir="auto" className="break-words font-heading text-2xl leading-none font-semibold tracking-tight">{student.fullName}</h1>
                    <AccountDot state={student.onlineAccount} manuallySuspended={student.manuallySuspended} />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary">{student.archivedAt ? "Archived" : "Active"}</Badge>
                    <Badge variant="secondary">{PARTICIPATION_LABELS[student.participationType]}</Badge>
                    {codesEnabled && studentCode && (
                      <Badge variant="outline" dir="ltr" className="font-mono font-semibold">{studentCode}</Badge>
                    )}
                    <Separator orientation="vertical" className="mx-0.5 h-3.5 self-auto" />
                    <StudentRecordLabels academy={academy} recordId={student.id} labelIds={student.labelIds} />
                  </div>
                  {(student.manuallySuspended || student.archivedAt || student.latestSuspensionChange) && (
                    <SuspensionStatus student={student} />
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {codesEnabled && !student.archivedAt && (
                  <Button variant="outline" size="sm" onClick={() => setCodeOpen(true)}>
                    <HugeiconsIcon icon={IdentityCardIcon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />
                    {studentCode ? "Student code" : "Assign code"}
                  </Button>
                )}
                {openSuspension && (
                  <Button variant="outline" size="sm" onClick={() => openSuspension(!student.manuallySuspended)}>
                    <HugeiconsIcon icon={student.manuallySuspended ? UserCheck01Icon : UserBlock01Icon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />
                    {student.manuallySuspended ? "Restore" : "Suspend"}
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  <HugeiconsIcon icon={student.archivedAt ? ViewIcon : PencilEdit02Icon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />
                  {student.archivedAt ? "View" : "Edit"}
                </Button>
              </div>
            </header>

            <StudentFacts
              student={student}
              grade={structure.data?.levelNames[student.levelId] ?? (structure.isPending ? "Loading grade…" : "Grade unavailable")}
              track={student.trackId ? track?.name ?? "Track unavailable" : undefined}
              group={student.primaryGroupId ? group?.name ?? (groups.isPending || archivedGroups.isPending ? "Loading group…" : "Group unavailable") : "No group assigned"}
            />

            {(structure.isError || groups.isError || archivedGroups.isError) && (
              <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
                Couldn’t load placement labels.
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (structure.isError) void structure.refetch();
                    if (groups.isError) void groups.refetch();
                    if (archivedGroups.isError) void archivedGroups.refetch();
                  }}
                >
                  Retry
                </Button>
              </div>
            )}

            <StudentStats physical={Boolean(physical)} attendance={attendance} learning={learning} assessments={assessments} />

            <div className="grid gap-4 xl:grid-cols-3">
              <div className="rise-in [--rise:6] flex min-w-0 flex-col gap-4 xl:col-span-2">
                {physical && <StudentAttendance query={attendance} base={base} />}
                <StudentAssessments academyId={academy.id} recordId={student.id} base={base} query={assessments} />
              </div>
              <div className="rise-in [--rise:7] flex min-w-0 flex-col gap-4">
                <StudentAttention
                  student={student}
                  physical={Boolean(physical)}
                  attendance={attendance}
                  learning={learning}
                  assessments={assessments}
                  base={base}
                  onRestoreAccess={openSuspension && student.manuallySuspended ? () => openSuspension(false) : undefined}
                />
                <StudentLearningSnapshot
                  student={student}
                  learning={learning}
                  codesEnabled={codesEnabled}
                  studentCode={studentCode}
                  onManageCode={codesEnabled && !student.archivedAt ? () => setCodeOpen(true) : undefined}
                />
              </div>
            </div>

            <div className="rise-in [--rise:8]">
              <StudentLearning key={placement} academyId={academy.id} recordId={student.id} placement={placement} query={learning} base={base} />
            </div>

            <StudentEditSheet academy={academy} recordId={editing ? recordId : null} onClose={() => setEditing(false)} />
            <StudentCodeDialog
              academy={academy}
              target={codeOpen ? { id: student.id, fullName: student.fullName, levelId: student.levelId } : null}
              onClose={() => setCodeOpen(false)}
            />
            {canSuspend && (
              <SuspensionDialog
                request={suspension}
                onClose={() => setSuspension(null)}
                onConfirm={(request, reason) => { setSuspension(null); void suspensionWrites.submit(request, reason); }}
              />
            )}
          </>
        )}
      </div>
    </article>
  );
}

function DetailsSkeleton() {
  return (
    <div className="flex flex-col gap-(--page-section-gap)" aria-hidden="true">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <Skeleton className="size-11 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-5 w-64" />
          </div>
        </div>
        <Skeleton className="h-9 w-28 rounded-md" />
      </div>
      <Skeleton className="rise-in h-18 rounded-xl" style={rise(1)} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[2, 3, 4, 5].map(index => <Skeleton key={index} className="rise-in h-31 rounded-xl" style={rise(index)} />)}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Skeleton className="rise-in h-96 rounded-xl xl:col-span-2" style={rise(6)} />
        <div className="flex flex-col gap-4">
          <Skeleton className="rise-in h-48 rounded-xl" style={rise(7)} />
          <Skeleton className="rise-in h-44 rounded-xl" style={rise(7)} />
        </div>
      </div>
    </div>
  );
}
