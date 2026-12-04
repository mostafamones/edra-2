import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { LinkSquare02Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";

import { fetchParentReport, fetchParentReportPage } from "../actions";
import { isReportToken } from "../types";
import { ParentReportView } from "./report";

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
  const report = useQuery({
    queryKey: ["parent-report", token],
    queryFn: () => fetchParentReport(token!),
    enabled: Boolean(token),
    staleTime: 60_000,
    gcTime: 0,
    retry: false,
  });

  if (token === undefined || (token && report.isPending)) return <ReportSkeleton />;
  if (report.data?.ok) return <ParentReportView report={report.data.report} loadOlder={page => fetchParentReportPage(token!, page)} />;
  const failed = report.isError || report.data?.reason === "error";
  return (
    <main className="mx-auto flex min-h-svh max-w-md items-center px-4">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><HugeiconsIcon icon={LinkSquare02Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
          <EmptyTitle>{failed ? "Couldn’t load this report" : "This report isn’t available"}</EmptyTitle>
        </EmptyHeader>
        {failed && <EmptyContent><Button variant="outline" onClick={() => void report.refetch()}>Retry</Button></EmptyContent>}
      </Empty>
    </main>
  );
}

function ReportSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8" aria-busy="true">
      <span role="status" className="sr-only">Loading report…</span>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-48 w-full rounded-xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map(index => <Skeleton key={index} className="h-20 rounded-xl" />)}</div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
