import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { toast } from "sonner";
import { QueryContent } from "@/components/shared/query-content";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { copyText } from "@/lib/clipboard";
import { adminReportsOptions } from "../queries";
import { issueReportPrompt, type IssueReport } from "../report-prompt";
import { formatCairoDateTime } from "../types";
import { AdminAccessDeniedView, useAdminAccess } from "./shell";

const PAGE_SIZE = 25;

async function copyReport(report: IssueReport, button: HTMLElement) {
  try {
    await copyText(issueReportPrompt(report), button);
    toast.success("Copied");
  } catch {
    toast.error("Couldn’t copy the report.");
  }
}

export function AdminReportsView() {
  const { userId } = useAdminAccess();
  const [page, setPage] = useState(0);
  const query = useQuery(adminReportsOptions(userId, page * PAGE_SIZE, PAGE_SIZE + 1));

  if (query.data?.status === "denied") {
    return <AdminAccessDeniedView reason="Platform admin access is required." />;
  }

  const rows = query.isError ? undefined : query.data?.rows;
  return <div className="page-shell max-w-none py-[var(--page-padding-x)]">
    <QueryContent query={{ ...query, data: rows }} label="reports" emptyTitle="No reports" isEmpty={rows => rows.length === 0}>
      {rows => <TooltipProvider delayDuration={300}><Table aria-label="Issue reports">
        <TableHeader>
          <TableRow>
            <TableHead>Reported at</TableHead>
            <TableHead>Screen</TableHead>
            <TableHead>Alert</TableHead>
            <TableHead>Error</TableHead>
            <TableHead><span className="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.slice(0, PAGE_SIZE).map(report => <TableRow key={report.id + report.created_at}>
            <TableCell>{formatCairoDateTime(report.created_at)}</TableCell>
            <TableCell className="max-w-64 whitespace-normal [overflow-wrap:anywhere]">{report.route}</TableCell>
            <TableCell className="max-w-80 whitespace-normal [overflow-wrap:anywhere]">{report.source}</TableCell>
            <TableCell className="max-w-96 whitespace-normal [overflow-wrap:anywhere]">
              <span className="line-clamp-3">{report.server_error?.split("\n")[0] || report.client_error || report.message || "—"}</span>
            </TableCell>
            <TableCell className="text-right">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="Copy report for an agent" onClick={event => void copyReport(report, event.currentTarget)}>
                    <HugeiconsIcon icon={Copy01Icon} strokeWidth={1.5} aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Copy report for an agent</TooltipContent>
              </Tooltip>
            </TableCell>
          </TableRow>)}
        </TableBody>
      </Table></TooltipProvider>}
    </QueryContent>
    {(page > 0 || (rows?.length ?? 0) > PAGE_SIZE) && <nav aria-label="Report pages" className="flex items-center justify-end gap-2">
      <Button type="button" size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
      <span className="text-sm tabular-nums">{page + 1}</span>
      <Button type="button" size="sm" variant="outline" disabled={(rows?.length ?? 0) <= PAGE_SIZE} onClick={() => setPage(page + 1)}>Next</Button>
    </nav>}
  </div>;
}
