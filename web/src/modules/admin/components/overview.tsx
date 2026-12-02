import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HeaderActions } from "@/components/shared/header-actions";
import { QueryContent } from "@/components/shared/query-content";
import { Segmented } from "@/components/shared/segmented";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  adminApiHealthOptions,
  adminLiveUsersOptions,
  adminOverviewOptions,
  clearAdminQueryCache,
  isAdminDeniedError,
} from "../queries";
import { formatCairoDate } from "../types";
import { OverviewAcademies } from "./overview/academies";
import { OverviewActivity } from "./overview/activity";
import { OverviewApi } from "./overview/api";
import { OverviewAttention } from "./overview/attention";
import { RANGE_OPTIONS, windows, type Range } from "./overview/model";
import { OverviewStats } from "./overview/stats";
import { OverviewTotals } from "./overview/totals";
import { AdminSection } from "./section";
import { AdminAccessDeniedView, useAdminAccess } from "./shell";

export function AdminOverviewView() {
  const access = useAdminAccess();
  const queryClient = useQueryClient();
  const [academyId, setAcademyId] = useState<string | null>(null);
  const [range, setRange] = useState<Range>("30d");

  const overviewQuery = useQuery(adminOverviewOptions(access.userId, academyId));
  const liveQuery = useQuery(adminLiveUsersOptions(access.userId, academyId));
  const apiSpikeQuery = useQuery(adminApiHealthOptions(access.userId, {
    days: 7,
    academyScope: academyId ?? "all",
    environment: "all",
    trafficType: "all",
    routeGroup: "all",
  }));

  const data = overviewQuery.data;
  const selectedAcademyName = useMemo(() => {
    if (!academyId || !data) return null;
    return data.academiesList.find((a) => a.id === academyId)?.name ?? null;
  }, [academyId, data]);

  if (
    (overviewQuery.error && isAdminDeniedError(overviewQuery.error))
    || (liveQuery.error && isAdminDeniedError(liveQuery.error))
  ) {
    clearAdminQueryCache(queryClient);
    return <AdminAccessDeniedView reason="Platform admin verification expired or was revoked." />;
  }

  return (
    <div className="page-shell max-w-none py-[var(--page-padding-x)]">
      <HeaderActions>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={academyId ?? "all"}
            onValueChange={(value) => setAcademyId(value === "all" ? null : value)}
          >
            <SelectTrigger aria-label="Academy filter" className="h-8 w-[13rem]">
              <SelectValue placeholder="All academies" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All nonsynthetic academies</SelectItem>
              {data?.academiesList.map((academy) => (
                <SelectItem key={academy.id} value={academy.id}>
                  {academy.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Segmented label="Reporting range" value={range} options={RANGE_OPTIONS} onChange={setRange} />
        </div>
      </HeaderActions>

      <h1 className="sr-only">{selectedAcademyName ?? "Platform overview"}</h1>

      <QueryContent
        query={overviewQuery}
        label="platform overview"
        isEmpty={() => false}
        emptyTitle="No platform metrics"
      >
        {(loaded) => {
          const { current, previous } = windows(loaded.series, range);
          return (
            <div className="flex flex-col gap-6">
              <AdminSection
                title={selectedAcademyName ?? "Platform"}
                bare
                action={
                  <span className="flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground tabular-nums">
                    {overviewQuery.isFetching && !overviewQuery.isPending && <Badge variant="secondary" className="text-xs font-normal">Refreshing</Badge>}
                    <span>{range === "24h" ? "Last 24 hours" : `${formatCairoDate(current[0].date)} – ${formatCairoDate(loaded.series.today)}`}</span>
                    <Badge variant="outline" className="text-xs font-normal">Africa/Cairo</Badge>
                  </span>
                }
              >
                <OverviewStats data={loaded} range={range} current={current} previous={previous} live={liveQuery} />
              </AdminSection>

              <div className="grid gap-6 xl:grid-cols-3">
                <OverviewActivity data={loaded} range={range} current={current} previous={previous} className="xl:col-span-2" />
                <div className="flex min-w-0 flex-col gap-6">
                  <OverviewAttention
                    data={loaded}
                    apiSpike={apiSpikeQuery.data && apiSpikeQuery.data.state !== "unconfigured" && apiSpikeQuery.data.state !== "unavailable"
                      ? apiSpikeQuery.data.headline
                      : null}
                  />
                  <OverviewApi health={apiSpikeQuery.data} />
                </div>
              </div>

              <div className="grid gap-6 xl:grid-cols-3">
                {loaded.academyActivity && <OverviewAcademies academies={loaded.academyActivity} range={range} className="xl:col-span-2" />}
                <OverviewTotals data={loaded} />
              </div>
            </div>
          );
        }}
      </QueryContent>
    </div>
  );
}
