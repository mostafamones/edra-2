import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { QueryContent } from "@/components/shared/query-content";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adminReportsOptions } from "../queries";
import { formatCairoDateTime } from "../types";
import { AdminAccessDeniedView, useAdminAccess } from "./shell";

const PAGE_SIZE = 25;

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
      {rows => <Table aria-label="Issue reports">
        <TableHeader>
          <TableRow>
            <TableHead>Reported at</TableHead>
            <TableHead>Screen</TableHead>
            <TableHead>Alert</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.slice(0, PAGE_SIZE).map(report => <TableRow key={report.id + report.created_at}>
            <TableCell>{formatCairoDateTime(report.created_at)}</TableCell>
            <TableCell className="max-w-64 whitespace-normal [overflow-wrap:anywhere]">{report.route}</TableCell>
            <TableCell className="max-w-80 whitespace-normal [overflow-wrap:anywhere]">{report.source}</TableCell>
          </TableRow>)}
        </TableBody>
      </Table>}
    </QueryContent>
    {(page > 0 || (rows?.length ?? 0) > PAGE_SIZE) && <nav aria-label="Report pages" className="flex items-center justify-end gap-2">
      <Button type="button" size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
      <span className="text-sm tabular-nums">{page + 1}</span>
      <Button type="button" size="sm" variant="outline" disabled={(rows?.length ?? 0) <= PAGE_SIZE} onClick={() => setPage(page + 1)}>Next</Button>
    </nav>}
  </div>;
}
