import { AcademicNotes } from "@/modules/notes";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { LinkSquare02Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";

import { fetchParentReport, fetchParentReportPage, fetchStaffParentReport, fetchStaffParentReportPage } from "../actions";
import { isReportToken, type PublicReport, type ReportPage } from "../types";
import { ParentReportView } from "./report";
import { ParentAnnouncements } from "@/modules/announcements";

/**
 * The public report. The secret is read from the URL fragment, which browsers never send to the
 * server or in referrers, and kept in memory only; it is posted to the server for each read.
 */
export function PublicParentReportPage() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const read = () => { const value = window.location.hash.slice(1); setToken(isReportToken(value) ? value : null); };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  return (
    <ReportScreen
      queryKey={["parent-report", token]}
      ready={token !== undefined}
      load={() => token ? fetchParentReport(token) : Promise.resolve({ ok: false, reason: "unavailable" })}
      loadOlder={page => fetchParentReportPage(token!, page)}
      announcements={token ? <><ParentAnnouncements source={{ kind: "report", token }} /><AcademicNotes source={{ kind: "report", token }} /></> : null}
    />
  );
}

/** The staff preview: the same page the parent sees, authorized by staff membership instead of the link. */
export function ParentReportPreviewPage({ academyId, recordId }: { academyId: string; recordId: string }) {
  return (
    <ReportScreen
      queryKey={["parent-report-preview", academyId, recordId]}
      ready
      load={async () => {
        const result = await fetchStaffParentReport(academyId, recordId);
        return result.ok ? { ok: true, report: result.data } : { ok: false, reason: result.code === "unavailable" ? "error" : "unavailable" };
      }}
      loadOlder={page => fetchStaffParentReportPage(academyId, recordId, page)}
      announcements={<><ParentAnnouncements source={{ kind: "preview", academyId, recordId }} /><AcademicNotes source={{ kind: "preview", academyId, id: recordId }} /></>}
    />
  );
}

function ReportScreen({ queryKey, ready, load, loadOlder, announcements }: {
  queryKey: unknown[]; ready: boolean; load: () => Promise<PublicReport>; loadOlder: (page: { before: string; beforeId: string }) => Promise<ReportPage>;
  announcements?: ReactNode;
}) {
  const report = useQuery({ queryKey, queryFn: load, enabled: ready, staleTime: 60_000, gcTime: 0, retry: false });
  const failed = report.isError || (report.data && !report.data.ok && report.data.reason === "error");
  return (
    <div className="min-h-svh bg-background">
      {!ready || report.isPending ? <ReportSkeleton />
        : report.data?.ok ? <ParentReportView report={report.data.report} loadOlder={loadOlder} announcements={announcements} />
        : (
          <main className="mx-auto flex min-h-svh max-w-md items-center px-4">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><HugeiconsIcon icon={LinkSquare02Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
                <EmptyTitle>{failed ? "Couldn’t load this report" : "This report isn’t available"}</EmptyTitle>
              </EmptyHeader>
              {failed && <EmptyContent><Button variant="outline" onClick={() => void report.refetch()}>Retry</Button></EmptyContent>}
            </Empty>
          </main>
        )}
    </div>
  );
}

function ReportSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 pt-8 pb-12 sm:px-6 sm:pt-12" aria-busy="true">
      <span role="status" className="sr-only">Loading report…</span>
      <div className="flex items-center gap-2.5"><Skeleton className="size-8 rounded-lg" /><Skeleton className="h-4 w-40" /></div>
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-56 w-full rounded-2xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map(index => <Skeleton key={index} className="h-28 rounded-2xl" />)}</div>
      <Skeleton className="h-72 w-full rounded-2xl" />
    </div>
  );
}
