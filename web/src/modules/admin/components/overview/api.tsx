import Link from "@/components/shared/link";
import type { AdminApiHealthData } from "../../types";
import { AdminSection } from "../section";

/** A glance at API health; the API Health page has the detail. */
export function OverviewApi({ health }: { health: AdminApiHealthData | undefined }) {
  const ready = health && (health.state === "ok" || health.state === "partial");
  const rows = ready ? [
    { label: "Requests", value: health.headline.requestCount.toLocaleString() },
    { label: "Error rate", value: `${(health.headline.errorRate * 100).toFixed(1)}%` },
    { label: "Server errors", value: health.headline.errors5xx.toLocaleString() },
    { label: "p95 response", value: health.headline.p95Ms === null ? "—" : `${Math.round(health.headline.p95Ms)} ms` },
  ] : [];
  return (
    <AdminSection
      title="API · last 7 days"
      action={<Link href="/api-health" className="text-xs text-muted-foreground hover:text-foreground">API Health</Link>}
    >
      {ready ? (
        <dl className="grid grid-cols-2 gap-px bg-border/60">
          {rows.map((row) => (
            <div key={row.label} className="flex flex-col gap-0.5 bg-card px-4 py-3">
              <dt className="text-xs text-muted-foreground">{row.label}</dt>
              <dd className="font-heading text-lg font-semibold tabular-nums">{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">{health ? "Telemetry unavailable" : "Loading"}</p>
      )}
    </AdminSection>
  );
}
