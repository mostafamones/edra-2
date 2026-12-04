import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useBreadcrumbTitle } from "@/components/shared/breadcrumb-title";
import { AcademyGate } from "@/modules/auth";
import { useCanonicalHref } from "@/modules/navigation";
import type { AcademyEntry } from "@/modules/academies";

import { fetchStaffParentReport, fetchStaffParentReportPage } from "../actions";
import { parentReportKeys } from "../queries";
import { ParentReportView } from "./report";

/** Staff preview of the exact parent presentation, authorized by staff membership rather than a link. */
export function ParentReportPreviewPage({ recordId }: { recordId: string }) {
  return <AcademyGate>{academy => <Preview key={`${academy.id}:${recordId}`} academy={academy} recordId={recordId} />}</AcademyGate>;
}

function Preview({ academy, recordId }: { academy: AcademyEntry; recordId: string }) {
  const href = useCanonicalHref();
  const report = useQuery({
    queryKey: parentReportKeys.preview(academy.id, recordId),
    queryFn: async () => {
      const result = await fetchStaffParentReport(academy.id, recordId);
      if (!result.ok) throw new Error(result.message);
      return result.data;
    },
    staleTime: 0,
  });
  useBreadcrumbTitle("Parent report", { label: report.data?.student.name ?? "Student", href: href(`/app/students/${recordId}`) });
  if (report.isPending) return <div className="mx-auto flex max-w-5xl flex-col gap-4 p-6"><Skeleton className="h-8 w-56" /><Skeleton className="h-64 rounded-xl" /></div>;
  if (report.isError) {
    return (
      <div role="alert" className="mx-auto max-w-5xl space-y-3 p-6">
        <p>{report.error.message}</p>
        <Button variant="outline" onClick={() => void report.refetch()}>Retry</Button>
      </div>
    );
  }
  return <ParentReportView report={report.data} loadOlder={page => fetchStaffParentReportPage(academy.id, recordId, page)} />;
}
