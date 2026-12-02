import type { AdminOverview } from "../../types";
import { AdminSection } from "../section";

/** Current platform totals that do not change with the range. */
export function OverviewTotals({ data, className }: { data: AdminOverview; className?: string }) {
  const { coverage } = data.hoursWatched;
  const rows: { label: string; value: string; detail?: string }[] = [
    { label: "Accounts", value: data.accounts.currentTotal.toLocaleString(), detail: data.accounts.scope === "academy" ? `${data.accounts.studentLinks ?? 0} students · ${data.accounts.staffAccounts ?? 0} staff` : undefined },
    { label: "Student records", value: data.studentRecords.currentTotal.toLocaleString(), detail: "Open years" },
    { label: "Staff", value: data.staff.currentTotal.toLocaleString() },
    { label: "Live sessions", value: data.sessions.live.toLocaleString() },
    { label: "Exams", value: data.assessments.exams.total.toLocaleString(), detail: `${data.assessments.exams.draft} draft` },
    { label: "Assignments", value: data.assessments.assignments.total.toLocaleString(), detail: `${data.assessments.assignments.draft} draft` },
    { label: "Tracked videos", value: `${coverage.trackedMuxAssets + coverage.trackedYoutubeAssets} of ${coverage.totalVideoAssets}` },
  ];
  return (
    <AdminSection title="Totals" className={className}>
      <dl className="divide-y divide-border/60">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-4 px-4 py-2.5 text-sm">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="flex items-baseline gap-2 tabular-nums">
              {row.detail && <span className="text-xs text-muted-foreground">{row.detail}</span>}
              <span className="font-medium">{row.value}</span>
            </dd>
          </div>
        ))}
      </dl>
    </AdminSection>
  );
}
