import { HugeiconsIcon } from "@hugeicons/react";
import { Building03Icon } from "@hugeicons/core-free-icons";
import Link from "@/components/shared/link";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCairoDateTime, type AdminAcademyActivity } from "../../types";
import { AdminSection } from "../section";
import { hours, WINDOW_KEY, type Range } from "./model";

const LIMIT = 8;

/** The academies doing the most in the selected range, by sessions, then hours watched. */
export function OverviewAcademies({ academies, range, className }: { academies: AdminAcademyActivity; range: Range; className?: string }) {
  const key = WINDOW_KEY[range];
  const rows = [...academies]
    .sort((a, b) => b.sessions[key] - a.sessions[key] || b.hours[key] - a.hours[key] || b.students - a.students)
    .slice(0, LIMIT);

  return (
    <AdminSection
      title="Most active academies"
      bare
      className={className}
      action={<Link href="/customers" className="text-xs text-muted-foreground hover:text-foreground">All customers</Link>}
    >
      {rows.length === 0 ? (
        <Empty className="py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={Building03Icon} size={20} strokeWidth={1.5} aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No academies yet</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table aria-label="Most active academies">
          <TableHeader>
            <TableRow>
              <TableHead>Academy</TableHead>
              <TableHead className="text-right">Sessions</TableHead>
              <TableHead className="text-right">Hours watched</TableHead>
              <TableHead className="text-right">Students</TableHead>
              <TableHead className="text-right">Staff</TableHead>
              <TableHead className="hidden md:table-cell">Last session</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.academyId}>
                <TableCell className="max-w-48 truncate">
                  <Link href={`/customers/${row.academyId}`} className="font-medium hover:underline">{row.name}</Link>
                </TableCell>
                <TableCell className="text-right tabular-nums">{row.sessions[key].toLocaleString()}</TableCell>
                <TableCell className="text-right tabular-nums">{hours(row.hours[key]).toFixed(1)}h</TableCell>
                <TableCell className="text-right tabular-nums">{row.students.toLocaleString()}</TableCell>
                <TableCell className="text-right tabular-nums">{row.staff.toLocaleString()}</TableCell>
                <TableCell className="hidden text-xs text-muted-foreground tabular-nums md:table-cell">
                  {row.lastSessionAt ? formatCairoDateTime(row.lastSessionAt) : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </AdminSection>
  );
}
