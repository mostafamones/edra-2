import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Archive02Icon, Calendar03Icon, File01Icon, IdentityCardIcon, MoreVerticalIcon, PencilEdit02Icon, RestoreBinIcon, SidebarRight01Icon, UserBlock01Icon, UserCheck01Icon, ViewIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HeaderActions } from "@/components/shared/header-actions";
import { LateSkeleton } from "@/components/shared/late-skeleton";
import { useBreadcrumbTitle } from "@/components/shared/breadcrumb-title";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import { rise } from "@/lib/rise";
import { AcademyGate } from "@/modules/auth";
import { useCanonicalHref } from "@/modules/navigation";
import { loadStructure, structureQueryKey, loadGroups, groupListQueryKey } from "@/modules/groups";
import type { AcademyEntry } from "@/modules/academies";
import { fetchStudentCodes, studentCodeQueryKeys } from "../../codes/queries";
import { useStudentCodeSettings } from "../../codes/use-settings";
import { StudentCodeDialog } from "../../codes/components/dialog";
import { fetchStudentRecord, studentRecordQueryKey, studentsRootKey, StudentRequestError } from "../queries";
import type { StudentListResult } from "../types";
import { studentAssessmentOptions, studentAttendanceOptions, studentLearningOptions, studentPlacement } from "../overview";
import { PARTICIPATION_LABELS } from "../validation";
import { canArchiveStudentRecords, canManageStudentSuspension } from "../permissions";
import { useStudentSuspension, type SuspensionRequest } from "../use-suspension";
import { StudentFacts } from "./facts";
import { StudentStats } from "./stats";
import { StudentAttention } from "./attention";
import { StudentLearningSnapshot } from "./learning-snapshot";
import { StudentRecordLabels } from "./record-labels";
import { StudentEditSheet } from "./edit-sheet";
import { StandingBadge } from "./standing-badge";
import { StudentAttendance } from "./attendance";
import { StudentSheet, type StudentSheetTab } from "./student-sheet";
import { StudentAssessments } from "./assessments";
import { StudentOnlineTimeline } from "./online-activity";
import { studentActivityOptions } from "../progress";
import { SuspensionDialog } from "./suspension-dialog";
import { ArchiveDialog, type ArchiveRequest } from "./archive-dialog";
import { SuspensionStatus } from "./suspension-status";
import { AccountDot } from "./table/account-dot";
import { ParentReportDialog, parentReportPreviewHref } from "@/modules/family";
import { isAcademyManager } from "@/modules/academies/roles";

const ENROLLED_DATE = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short", year: "numeric" });

export function StudentDetailsPage({ recordId, returnQuery = "" }: { recordId: string; returnQuery?: string }) {
  return <AcademyGate>{academy => <Details key={`${academy.id}:${recordId}`} academy={academy} recordId={recordId} returnQuery={returnQuery} />}</AcademyGate>;
}

function Details({ academy, recordId, returnQuery }: { academy: AcademyEntry; recordId: string; returnQuery: string }) {
  const href = useCanonicalHref();
  const [editing, setEditing] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [progressOpen, setProgressOpen] = useState(false);
  const [progressTab, setProgressTab] = useState<StudentSheetTab>("assessments");
  const openProgress = (tab: StudentSheetTab) => { setProgressTab(tab); setProgressOpen(true); };
  const [suspension, setSuspension] = useState<SuspensionRequest | null>(null);
  const suspensionWrites = useStudentSuspension(academy.id, { reopen: setSuspension });
  const canSuspend = canManageStudentSuspension(academy.role);
  const canArchive = canArchiveStudentRecords(academy.role);
  const [archiveRequest, setArchiveRequest] = useState<ArchiveRequest | null>(null);
  const record = useQuery({ queryKey: studentRecordQueryKey(academy.id, recordId), queryFn: ({ signal }) => fetchStudentRecord(academy.id, recordId, signal), staleTime: 0 });
  const student = record.data;
  const physical = student?.participationType === "in_person";
  const structure = useQuery({ queryKey: structureQueryKey(academy.id), queryFn: () => loadStructure(academy.id) });
  const hasGroup = physical && Boolean(student?.primaryGroupId);
  const groups = useQuery({ queryKey: groupListQueryKey(academy.id, false), queryFn: () => loadGroups(academy.id), enabled: hasGroup });
  const archivedGroups = useQuery({ queryKey: groupListQueryKey(academy.id, true), queryFn: () => loadGroups(academy.id, { archived: true }), enabled: hasGroup });
  const placement = student ? studentPlacement(student) : "";
  const learning = useQuery({ ...studentLearningOptions(academy.id, recordId, 0, placement), enabled: Boolean(student) });
  const attendance = useQuery({ ...studentAttendanceOptions(academy.id, student?.academicYearId ?? "", recordId), enabled: physical });
  const assessments = useQuery({ ...studentAssessmentOptions(academy.id, recordId), enabled: Boolean(student) });
  const activity = useQuery({ ...studentActivityOptions(academy.id, recordId, placement), enabled: Boolean(student) && !physical });
  const codesEnabled = useStudentCodeSettings(academy.id).data?.enabled ?? false;
  const codes = useQuery({
    queryKey: [...studentCodeQueryKeys.listCodes(academy.id), [recordId]],
    queryFn: ({ signal }) => fetchStudentCodes(academy.id, [recordId], signal),
    enabled: codesEnabled && Boolean(student),
  });
  const studentCode = codes.data?.[recordId] ?? null;
  // Hold the page until its first sections have loaded so they don't land one by one and shift the layout; latched so later refetches never hide it.
  const [ready, setReady] = useState(false);
  if (!ready && student && !learning.isPending && !assessments.isPending && !(physical && attendance.isPending)) setReady(true);
  const loading = !record.isError && (record.isPending || !ready);

  const returnParams = new URLSearchParams(returnQuery);
  returnParams.delete("record");
  // The list already fetched this student's name; use it so the breadcrumb doesn't flash "Student" while the record loads.
  const queryClient = useQueryClient();
  const [listedName] = useState(() => queryClient.getQueriesData<StudentListResult>({ queryKey: [...studentsRootKey(academy.id), "list"] }).flatMap(([, data]) => data?.rows ?? []).find(row => row.id === recordId)?.fullName);
  useBreadcrumbTitle(student?.fullName ?? listedName ?? "Student", { label: "Students", href: href(`/app/students${returnParams.size ? `?${returnParams}` : ""}`) });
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
        <LateSkeleton pending={loading} skeleton={<DetailsSkeleton physical={student ? physical : true} />} />
        {loading && <span role="status" className="sr-only">Loading student…</span>}
        {record.isError && (
          <div role="alert" className="space-y-3">
            <p>{record.error instanceof StudentRequestError && record.error.status === 404 ? "Student not found" : "Couldn’t refresh student"}</p>
            <Button variant="outline" onClick={() => void record.refetch()}>Retry</Button>
          </div>
        )}
        {student && ready && (
          <>
            <HeaderActions>
              <Tooltip delayDuration={350}>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Open student sheet"
                    aria-expanded={progressOpen}
                    onClick={() => openProgress("overview")}
                  >
                    <HugeiconsIcon icon={SidebarRight01Icon} strokeWidth={1.5} aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Student sheet</TooltipContent>
              </Tooltip>
            </HeaderActions>
            <div className="grid gap-3 xl:grid-cols-2">
              <Card className="rise-in gap-5 rounded-xl p-5 sm:p-6">
                <header className="min-w-0 space-y-0.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <h1 dir="auto" className="break-words font-heading text-2xl leading-none font-semibold tracking-tight">{student.fullName}</h1>
                      <AccountDot state={student.onlineAccount} manuallySuspended={student.manuallySuspended} />
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {codesEnabled && !student.archivedAt && (
                        <Button variant="outline" size="sm" onClick={() => setCodeOpen(true)}>
                          <HugeiconsIcon icon={IdentityCardIcon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />
                          {studentCode ? "Student code" : "Assign code"}
                        </Button>
                      )}
                      <Tooltip delayDuration={500}>
                        <TooltipTrigger asChild>
                          <Button variant="outline" size="icon-sm" aria-label={student.archivedAt ? "View" : "Edit"} onClick={() => setEditing(true)}>
                            <HugeiconsIcon icon={student.archivedAt ? ViewIcon : PencilEdit02Icon} strokeWidth={1.5} aria-hidden="true" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{student.archivedAt ? "View" : "Edit"}</TooltipContent>
                      </Tooltip>
                        <DropdownMenu>
                          <Tooltip delayDuration={500}>
                            <TooltipTrigger asChild>
                              <DropdownMenuTrigger asChild>
                                <Button variant="outline" size="icon-sm" aria-label="More actions">
                                  <HugeiconsIcon icon={MoreVerticalIcon} strokeWidth={1.5} aria-hidden="true" />
                                </Button>
                              </DropdownMenuTrigger>
                            </TooltipTrigger>
                            <TooltipContent>More actions</TooltipContent>
                          </Tooltip>
                          <DropdownMenuContent align="end" className="w-52">
                            {isAcademyManager(academy.role) ? (
                              <DropdownMenuItem onSelect={() => setReportOpen(true)}>
                                <HugeiconsIcon icon={File01Icon} strokeWidth={1.5} />
                                Parent report
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem asChild>
                                <a href={parentReportPreviewHref(academy.id, student.id)} target="_blank" rel="noopener noreferrer">
                                  <HugeiconsIcon icon={File01Icon} strokeWidth={1.5} />
                                  Preview parent report
                                </a>
                              </DropdownMenuItem>
                            )}
                            {openSuspension && (
                              <DropdownMenuItem onSelect={() => openSuspension(!student.manuallySuspended)}>
                                <HugeiconsIcon icon={student.manuallySuspended ? UserCheck01Icon : UserBlock01Icon} strokeWidth={1.5} />
                                {student.manuallySuspended ? "Restore access" : "Suspend access"}
                              </DropdownMenuItem>
                            )}
                            {canArchive && (student.archivedAt
                              ? <DropdownMenuItem onSelect={() => setArchiveRequest({ archive: false, records: [{ id: student.id, version: student.version }], name: student.fullName })}><HugeiconsIcon icon={RestoreBinIcon} strokeWidth={1.5} />Restore</DropdownMenuItem>
                              : <DropdownMenuItem variant="destructive" onSelect={() => setArchiveRequest({ archive: true, records: [{ id: student.id, version: student.version }], name: student.fullName })}><HugeiconsIcon icon={Archive02Icon} strokeWidth={1.5} />Archive</DropdownMenuItem>)}
                          </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                  </div>
                  <div className="mt-2 flex max-w-[80%] items-center gap-1.5 *:shrink-0 [&>:last-child]:shrink">
                    <Badge variant="secondary">{student.archivedAt ? "Archived" : "Active"}</Badge>
                    <Badge variant="secondary">{PARTICIPATION_LABELS[student.participationType]}</Badge>
                    {student.standing && <StandingBadge standing={student.standing} />}
                    {codesEnabled && studentCode && (
                      <Badge variant="outline" dir="ltr" className="font-mono font-semibold">{studentCode}</Badge>
                    )}
                    <Separator orientation="vertical" className="mx-0.5 h-3.5 !self-center" />
                    <StudentRecordLabels academy={academy} recordId={student.id} labelIds={student.labelIds} />
                  </div>
                  {(student.manuallySuspended || student.archivedAt || student.latestSuspensionChange) && (
                    <SuspensionStatus student={student} />
                  )}
                </header>
                <div className="mt-auto">
                  <StudentFacts
                    student={student}
                    grade={structure.data?.levelNames[student.levelId] ?? (structure.isPending ? "Loading grade…" : "Grade unavailable")}
                    track={student.trackId ? track?.name ?? "Track unavailable" : undefined}
                    group={student.primaryGroupId ? group?.name ?? (groups.isPending || archivedGroups.isPending ? "Loading group…" : "Group unavailable") : "No group assigned"}
                  />
                </div>
                <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <HugeiconsIcon icon={Calendar03Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
                  Enrolled {ENROLLED_DATE.format(new Date(student.createdAt))}
                </p>
              </Card>
              <StudentStats physical={Boolean(physical)} attendance={attendance} learning={learning} assessments={assessments} onOpen={openProgress} />
            </div>
            {!physical && <div className="rise-in [--rise:5]"><StudentOnlineTimeline query={activity} /></div>}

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

            <div className="grid gap-4 xl:grid-cols-3">
              <div className="rise-in [--rise:6] flex min-w-0 flex-col gap-4 xl:col-span-2">
                {physical && <StudentAttendance query={attendance} base={base} />}
                <StudentAssessments base={base} query={assessments} onViewAll={() => openProgress("assessments")} />
              </div>
              {/* A size container: the rail takes the left column's height instead of setting it, so both bottoms line up, and Needs attention can query that height. */}
              <div className="rise-in [--rise:7] flex min-w-0 flex-col gap-4 xl:min-h-[34rem] xl:[container-type:size]">
                <StudentAttention
                  student={student}
                  physical={Boolean(physical)}
                  attendance={attendance}
                  learning={learning}
                  assessments={assessments}
                  base={base}
                  onRestoreAccess={openSuspension && student.manuallySuspended ? () => openSuspension(false) : undefined}
                  onOpen={() => openProgress("overview")}
                />
                <StudentLearningSnapshot
                  student={student}
                  learning={learning}
                  codesEnabled={codesEnabled}
                  studentCode={studentCode}
                  onManageCode={codesEnabled && !student.archivedAt ? () => setCodeOpen(true) : undefined}
                  onViewProgress={() => openProgress("progress")}
                />
              </div>
            </div>


            <StudentSheet
              academy={academy}
              recordId={student.id}
              base={base}
              tab={progressTab}
              onTabChange={setProgressTab}
              open={progressOpen}
              onOpenChange={setProgressOpen}
              onRestoreAccess={openSuspension && student.manuallySuspended ? () => { setProgressOpen(false); openSuspension(false); } : undefined}
            />
            <ParentReportDialog academyId={academy.id} recordId={student.id} open={reportOpen} onOpenChange={setReportOpen} />
            <StudentEditSheet academy={academy} recordId={editing ? recordId : null} onClose={() => setEditing(false)} />
            <StudentCodeDialog
              academy={academy}
              target={codeOpen ? { id: student.id, fullName: student.fullName, levelId: student.levelId } : null}
              onClose={() => setCodeOpen(false)}
            />
            {canArchive && (
              <ArchiveDialog
                academyId={academy.id}
                academicYearId={student.academicYearId}
                request={archiveRequest}
                onClose={() => setArchiveRequest(null)}
                onDone={() => {}}
              />
            )}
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

/** Mirrors the loaded page: card shells hold pulsing lines (rise-in sits on the shells, since it would replace the pulse animation on a Skeleton). */
function DetailsSkeleton({ physical }: { physical: boolean }) {
  const card = "rise-in rounded-xl";
  return (
    <div className="flex flex-col gap-(--page-section-gap)" aria-hidden="true">
      <div className="grid gap-3 xl:grid-cols-2">
        <Card className={`${card} gap-5 p-5 sm:p-6`} style={rise(1)}>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3"><Skeleton className="h-7 w-48" /><div className="flex gap-1.5"><Skeleton className="size-8" /><Skeleton className="size-8" /></div></div>
            <div className="flex gap-1.5"><Skeleton className="h-5 w-20 rounded-full" /><Skeleton className="h-5 w-24 rounded-full" /><Skeleton className="h-5 w-16 rounded-full" /></div>
          </div>
          <div className="mt-auto grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
            {[0, 1, 2, 3].map(index => <div key={index} className="flex items-start gap-3"><Skeleton className="size-8 shrink-0 rounded-lg" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-16" /><Skeleton className="h-4 w-32" /></div></div>)}
          </div>
          <Skeleton className="h-4 w-36" />
        </Card>
        <div className="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2">
          {Array.from({ length: physical ? 4 : 3 }, (_, index) => (
            <Card key={index} className={`${card} gap-2 px-5 pt-4 pb-5 ${!physical && index === 0 ? "sm:col-span-2" : ""}`} style={rise(index + 2)}>
              <Skeleton className="h-4 w-24" /><Skeleton className="h-9 w-20" /><Skeleton className="h-3 w-32" />
            </Card>
          ))}
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
          {physical && (
            <Card className={`${card} gap-3 px-6 py-5`} style={rise(6)}>
              <Skeleton className="h-5 w-24" />
              <div className="flex items-end justify-between"><Skeleton className="h-10 w-40" /><Skeleton className="h-4 w-36" /></div>
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-64" />
            </Card>
          )}
          <Card className={`${card} flex-1 gap-4 px-6 py-5`} style={rise(6)}>
            <div className="flex items-start justify-between gap-3"><div className="space-y-3"><Skeleton className="h-5 w-28" /><Skeleton className="h-10 w-48" /></div><div className="flex gap-2"><Skeleton className="h-8 w-20" /><Skeleton className="h-8 w-24" /></div></div>
            <Skeleton className="h-20 w-full rounded-lg" />
            <Skeleton className="h-52 w-full rounded-lg xl:h-auto xl:min-h-52 xl:flex-1" />
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-4 xl:min-h-[34rem] xl:[contain:size]">
          <Card className={`${card} shrink-0 gap-0 py-0`} style={rise(7)}>
            <div className="border-b px-5 py-4"><Skeleton className="h-6 w-36" /></div>
            <div className="flex items-center gap-3 px-5 py-3"><Skeleton className="size-8 shrink-0 rounded-lg" /><div className="flex-1 space-y-1.5"><Skeleton className="h-4 w-48" /><Skeleton className="h-3 w-32" /></div></div>
          </Card>
          <Card className={`${card} min-h-0 flex-1 gap-0 py-0`} style={rise(7)}>
            <div className="flex items-center justify-between border-b px-5 py-4"><Skeleton className="h-6 w-40" /><Skeleton className="h-8 w-20" /></div>
            <div className="space-y-4 p-5"><Skeleton className="h-2 w-full rounded-full" /><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-full" /></div>
          </Card>
        </div>
      </div>
    </div>
  );
}
