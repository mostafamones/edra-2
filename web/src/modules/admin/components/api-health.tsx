import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  ArrowDown02Icon,
  ArrowUp02Icon,
  ArrowUpDownIcon,
  ChartHistogramIcon,
  FilterRemoveIcon,
} from "@hugeicons/core-free-icons";
import { HeaderActions } from "@/components/shared/header-actions";
import { QueryContent } from "@/components/shared/query-content";
import { Segmented } from "@/components/shared/segmented";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import type { ApiHealthRouteRow } from "@/lib/cloudflare/analytics.server";
import { adminApiHealthOptions, clearAdminQueryCache, isAdminDeniedError } from "../queries";
import { formatCairoDate } from "../types";
import { AdminAccessDeniedView, useAdminAccess } from "./shell";

type RangeDays = "7" | "30" | "90";
type SortColumn = "routeGroup" | "requests" | "errorRate" | "p50Ms" | "p95Ms";
type SortDirection = "asc" | "desc";

const RANGE_OPTIONS: { value: RangeDays; label: string }[] = [
  { value: "7", label: "7d" },
  { value: "30", label: "30d" },
  { value: "90", label: "90d" },
];

const TRAFFIC_CONFIG = {
  requests: { label: "Requests", color: "var(--chart-1)" },
  errors4xx: { label: "4xx", color: "var(--chart-4)" },
  errors5xx: { label: "5xx", color: "var(--destructive)" },
} satisfies ChartConfig;

const LATENCY_CONFIG = {
  p50Ms: { label: "p50 (ms)", color: "var(--chart-2)" },
  p95Ms: { label: "p95 (ms)", color: "var(--chart-3)" },
} satisfies ChartConfig;

const shortDayFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: ACADEMY_TIME_ZONE,
  day: "numeric",
  month: "short",
});

function formatShortDay(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return shortDayFmt.format(new Date(Date.UTC(y, m - 1, d, 12, 0)));
}

function formatPct(rate: number): string {
  return `${(rate * 100).toFixed(rate > 0 && rate < 0.01 ? 2 : 1)}%`;
}

function formatMs(ms: number | null): string {
  if (ms === null) return "—";
  return `${Math.round(ms)} ms`;
}

export function AdminApiHealthView() {
  const access = useAdminAccess();
  const queryClient = useQueryClient();

  const [days, setDays] = useState<7 | 30 | 90>(7);
  const [academyScope, setAcademyScope] = useState<string>("all");
  const [environment, setEnvironment] = useState<string>("all");
  const [trafficType, setTrafficType] = useState<"all" | "public_api" | "server_fn">("all");
  const [routeGroup, setRouteGroup] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortColumn>("requests");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");

  const queryInput = { days, academyScope, environment, trafficType, routeGroup };
  const healthQuery = useQuery(adminApiHealthOptions(access.userId, queryInput));
  const data = healthQuery.data;

  const sortedRoutes = useMemo(() => {
    if (!data) return [];
    const list = [...data.routes];
    list.sort((a, b) => {
      if (sortBy === "routeGroup") {
        const cmp = a.routeGroup.localeCompare(b.routeGroup);
        return sortDir === "asc" ? cmp : -cmp;
      }
      const cmp = a[sortBy] - b[sortBy];
      return sortDir === "asc" ? cmp : -cmp;
    });
    return list;
  }, [data, sortBy, sortDir]);

  if (healthQuery.error && isAdminDeniedError(healthQuery.error)) {
    clearAdminQueryCache(queryClient);
    return <AdminAccessDeniedView reason="Platform admin verification expired or was revoked." />;
  }

  const hasFilters = academyScope !== "all" || environment !== "all" || trafficType !== "all" || routeGroup !== "all";
  function resetFilters() {
    setAcademyScope("all");
    setEnvironment("all");
    setTrafficType("all");
    setRouteGroup("all");
  }

  function toggleSort(column: SortColumn) {
    if (sortBy === column) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(column);
      setSortDir(column === "routeGroup" ? "asc" : "desc");
    }
  }

  return (
    <div className="page-shell max-w-none space-y-5 py-[var(--page-padding-x)]">
      <HeaderActions>
        <Segmented
          label="API health range"
          value={String(days) as RangeDays}
          options={RANGE_OPTIONS}
          onChange={(value) => setDays(Number(value) as 7 | 30 | 90)}
        />
      </HeaderActions>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-heading text-2xl font-semibold tracking-tight">API Health</h1>
            <Badge variant="outline" className="text-xs font-normal">Africa/Cairo</Badge>
            <Badge variant="outline" className="text-xs font-normal">90-day retention</Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={academyScope} onValueChange={setAcademyScope}>
            <SelectTrigger aria-label="Academy attribution scope" className="h-8 w-[12.5rem]">
              <SelectValue placeholder="All traffic" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All traffic</SelectItem>
              <SelectItem value="unattributed">Unattributed traffic</SelectItem>
              {data?.academiesList.map((academy) => (
                <SelectItem key={academy.id} value={academy.id}>
                  {academy.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={environment} onValueChange={setEnvironment}>
            <SelectTrigger aria-label="Environment filter" className="h-8 w-[9rem]">
              <SelectValue placeholder="Environment" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All environments</SelectItem>
              {(data?.availableEnvironments ?? []).map((env) => (
                <SelectItem key={env} value={env}>{env}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={trafficType} onValueChange={(v) => setTrafficType(v as "all" | "public_api" | "server_fn")}>
            <SelectTrigger aria-label="Traffic type filter" className="h-8 w-[10rem]">
              <SelectValue placeholder="Traffic type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All traffic types</SelectItem>
              <SelectItem value="public_api">Public API</SelectItem>
              <SelectItem value="server_fn">Server functions</SelectItem>
            </SelectContent>
          </Select>

          <Select value={routeGroup} onValueChange={setRouteGroup}>
            <SelectTrigger aria-label="Route group filter" className="h-8 w-[12rem]">
              <SelectValue placeholder="Route group" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All route groups</SelectItem>
              {(data?.availableRouteGroups ?? []).map((group) => (
                <SelectItem key={group} value={group}>{group}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {hasFilters && (
            <Button type="button" variant="ghost" size="sm" onClick={resetFilters} className="h-8 gap-1.5">
              <HugeiconsIcon icon={FilterRemoveIcon} size={15} strokeWidth={1.5} aria-hidden="true" />
              Clear filters
            </Button>
          )}
        </div>
      </div>

      <QueryContent
        query={healthQuery}
        label="API health"
        isEmpty={() => false}
        emptyTitle="No API health data"
      >
        {(health) => (
          <div className="space-y-4">
            {(health.state !== "ok" || health.sampled || health.truncatedByRetention) && (
              <Alert variant={health.state === "unavailable" ? "destructive" : "default"}>
                <HugeiconsIcon icon={Alert02Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
                <AlertTitle>
                  {health.state === "unconfigured"
                    ? "Analytics Engine query unconfigured"
                    : health.state === "unavailable"
                      ? "Analytics Engine query unavailable"
                      : health.state === "partial"
                        ? "Partial telemetry results"
                        : health.sampled
                          ? `Sampled dataset (up to ${health.maxSampleInterval}x)`
                          : "At 90-day retention boundary"}
                </AlertTitle>
                {health.note && <AlertDescription>{health.note}</AlertDescription>}
              </Alert>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <Card className="flex flex-col gap-1.5 rounded-xl p-5 shadow-none">
                <span className="text-sm text-muted-foreground">Request count · {days}d</span>
                <span className="font-heading text-3xl font-semibold tabular-nums tracking-tight">
                  {health.state === "unconfigured" || health.state === "unavailable"
                    ? "—"
                    : health.headline.requestCount.toLocaleString()}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {health.headline.attributedRequests.toLocaleString()} attributed ·{" "}
                  {health.headline.unattributedRequests.toLocaleString()} unattributed
                  {health.previousHeadline && ` · prior: ${health.previousHeadline.requestCount.toLocaleString()}`}
                </span>
              </Card>

              <Card className="flex flex-col gap-1.5 rounded-xl p-5 shadow-none">
                <span className="text-sm text-muted-foreground">Error rate (4xx + 5xx)</span>
                <span className="font-heading text-3xl font-semibold tabular-nums tracking-tight">
                  {health.state === "unconfigured" || health.state === "unavailable"
                    ? "—"
                    : formatPct(health.headline.errorRate)}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {health.headline.errors4xx.toLocaleString()} 4xx · {health.headline.errors5xx.toLocaleString()} 5xx
                  {health.previousHeadline && ` · prior: ${formatPct(health.previousHeadline.errorRate)}`}
                </span>
              </Card>

              <Card className="flex flex-col gap-1.5 rounded-xl p-5 shadow-none">
                <span className="text-sm text-muted-foreground">p95 response time</span>
                <span className="font-heading text-3xl font-semibold tabular-nums tracking-tight">
                  {health.state === "unconfigured" || health.state === "unavailable"
                    ? "—"
                    : formatMs(health.headline.p95Ms)}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  p50: {formatMs(health.headline.p50Ms)}
                  {health.previousHeadline && ` · prior p95: ${formatMs(health.previousHeadline.p95Ms)}`}
                </span>
              </Card>
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <Card className="min-w-0 gap-4 rounded-xl pb-4 shadow-none">
                <div className="px-6 pt-5">
                  <h2 className="text-sm font-medium">Requests &amp; errors over time</h2>
                </div>
                {health.series.length === 0 ? (
                  <div className="flex h-60 items-center justify-center text-sm text-muted-foreground">
                    No series points in selected window
                  </div>
                ) : (
                  <ChartContainer config={TRAFFIC_CONFIG} className="aspect-auto h-64 w-full px-3">
                    <AreaChart
                      data={health.series.map((s) => ({ ...s, label: formatShortDay(s.date) }))}
                      margin={{ left: 6, right: 16, top: 8, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} tick={{ fontSize: 11 }} />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} tick={{ fontSize: 11 }} />
                      <ChartTooltip
                        content={({ active, payload }) => {
                          const row = payload?.[0]?.payload as ((typeof health.series)[number] & { label: string }) | undefined;
                          if (!active || !row) return null;
                          return (
                            <div className="grid gap-1 rounded-lg border bg-background px-3 py-2 text-xs shadow-xl tabular-nums">
                              <span className="font-medium">{formatCairoDate(row.date)}</span>
                              <span>Requests: {row.requests.toLocaleString()}</span>
                              <span>4xx: {row.errors4xx.toLocaleString()} ({formatPct(row.errorRate)})</span>
                              <span>5xx: {row.errors5xx.toLocaleString()}</span>
                            </div>
                          );
                        }}
                      />
                      <Area type="monotone" dataKey="requests" stroke="var(--color-requests)" fill="var(--color-requests)" fillOpacity={0.12} strokeWidth={1.5} isAnimationActive={false} />
                      <Area type="monotone" dataKey="errors4xx" stroke="var(--color-errors4xx)" fill="var(--color-errors4xx)" fillOpacity={0.14} strokeWidth={1.5} isAnimationActive={false} />
                      <Area type="monotone" dataKey="errors5xx" stroke="var(--color-errors5xx)" fill="var(--color-errors5xx)" fillOpacity={0.2} strokeWidth={1.5} isAnimationActive={false} />
                      <ChartLegend content={<ChartLegendContent />} />
                    </AreaChart>
                  </ChartContainer>
                )}
              </Card>

              <Card className="min-w-0 gap-4 rounded-xl pb-4 shadow-none">
                <div className="px-6 pt-5">
                  <h2 className="text-sm font-medium">Server response latency over time</h2>
                </div>
                {health.series.length === 0 ? (
                  <div className="flex h-60 items-center justify-center text-sm text-muted-foreground">
                    No latency samples in selected window
                  </div>
                ) : (
                  <ChartContainer config={LATENCY_CONFIG} className="aspect-auto h-64 w-full px-3">
                    <AreaChart
                      data={health.series.map((s) => ({ ...s, label: formatShortDay(s.date) }))}
                      margin={{ left: 6, right: 16, top: 8, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} tick={{ fontSize: 11 }} />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} tick={{ fontSize: 11 }} />
                      <ChartTooltip
                        content={({ active, payload }) => {
                          const row = payload?.[0]?.payload as ((typeof health.series)[number] & { label: string }) | undefined;
                          if (!active || !row) return null;
                          return (
                            <div className="grid gap-1 rounded-lg border bg-background px-3 py-2 text-xs shadow-xl tabular-nums">
                              <span className="font-medium">{formatCairoDate(row.date)}</span>
                              <span>p50: {row.p50Ms} ms</span>
                              <span>p95: {row.p95Ms} ms</span>
                            </div>
                          );
                        }}
                      />
                      <Area type="monotone" dataKey="p50Ms" stroke="var(--color-p50Ms)" fill="var(--color-p50Ms)" fillOpacity={0.14} strokeWidth={1.5} isAnimationActive={false} />
                      <Area type="monotone" dataKey="p95Ms" stroke="var(--color-p95Ms)" fill="var(--color-p95Ms)" fillOpacity={0.16} strokeWidth={1.5} isAnimationActive={false} />
                      <ChartLegend content={<ChartLegendContent />} />
                    </AreaChart>
                  </ChartContainer>
                )}
              </Card>
            </div>

            <Card className="rounded-xl p-5 shadow-none">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <h2 className="text-sm font-semibold">Cloudflare Worker operational context</h2>
                <Badge variant={health.workerContext.state === "ok" ? "secondary" : "outline"} className="text-xs font-normal">
                  {health.workerContext.state === "ok"
                    ? health.workerContext.sampled ? "Sampled" : "Worker-wide"
                    : health.workerContext.state}
                </Badge>
              </div>
              {health.workerContext.state !== "ok" ? (
                <p className="text-sm text-muted-foreground">
                  {health.workerContext.note ?? "Worker-wide Cloudflare metrics unavailable."}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6 tabular-nums">
                  <div>
                    <span className="block text-xs text-muted-foreground">Invocations</span>
                    <span className="font-semibold">{health.workerContext.invocations.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Worker errors</span>
                    <span className="font-semibold">{health.workerContext.errors.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Subrequests</span>
                    <span className="font-semibold">{health.workerContext.subrequests.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">CPU p50 / p95</span>
                    <span className="font-semibold">
                      {health.workerContext.cpuP50Us ?? "—"} / {health.workerContext.cpuP95Us ?? "—"} us
                    </span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">CPU p99</span>
                    <span className="font-semibold">{health.workerContext.cpuP99Us ?? "—"} us</span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Duration p50 / p95</span>
                    <span className="font-semibold">
                      {formatMs(health.workerContext.durationP50Ms)} / {formatMs(health.workerContext.durationP95Ms)}
                    </span>
                  </div>
                </div>
              )}
            </Card>

            <Card className="overflow-hidden rounded-xl p-0 shadow-none">
              <div className="flex items-center justify-between border-b px-5 py-4">
                <h2 className="text-sm font-semibold">Route groups</h2>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {sortedRoutes.length} {sortedRoutes.length === 1 ? "route group" : "route groups"}
                </span>
              </div>

              {sortedRoutes.length === 0 ? (
                <Empty className="border-none py-12">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <HugeiconsIcon icon={ChartHistogramIcon} size={20} strokeWidth={1.5} aria-hidden="true" />
                    </EmptyMedia>
                    <EmptyTitle>No route telemetry recorded</EmptyTitle>
                  </EmptyHeader>
                  {hasFilters && (
                    <EmptyContent>
                      <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                        Clear filters
                      </Button>
                    </EmptyContent>
                  )}
                </Empty>
              ) : (
                <>
                  <div className="divide-y md:hidden">
                    {sortedRoutes.map((row) => (
                      <div key={`${row.trafficType}:${row.routeGroup}`} className="space-y-1.5 p-4 text-sm tabular-nums">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-xs font-medium">{row.routeGroup}</span>
                          <Badge variant="outline" className="text-[11px] font-normal">
                            {row.trafficType === "public_api" ? "Public API" : "Server fn"}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
                          <span>{row.requests.toLocaleString()} req</span>
                          <span>Err {formatPct(row.errorRate)}</span>
                          <span>p50 {row.p50Ms} ms</span>
                          <span>p95 {row.p95Ms} ms</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="hidden md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <SortableHead label="Route group" column="routeGroup" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} />
                          <TableHead>Type</TableHead>
                          <SortableHead label="Requests" column="requests" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} align="right" />
                          <SortableHead label="Error rate" column="errorRate" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} align="right" />
                          <SortableHead label="p50" column="p50Ms" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} align="right" />
                          <SortableHead label="p95" column="p95Ms" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} align="right" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sortedRoutes.map((row: ApiHealthRouteRow) => (
                          <TableRow key={`${row.trafficType}:${row.routeGroup}`}>
                            <TableCell className="font-mono text-xs">{row.routeGroup}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-[11px] font-normal">
                                {row.trafficType === "public_api" ? "Public API" : "Server fn"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{row.requests.toLocaleString()}</TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatPct(row.errorRate)}
                              <span className="ml-1.5 text-xs text-muted-foreground">
                                ({row.errors4xx}/{row.errors5xx})
                              </span>
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{row.p50Ms} ms</TableCell>
                            <TableCell className="text-right tabular-nums">{row.p95Ms} ms</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )}
            </Card>
          </div>
        )}
      </QueryContent>
    </div>
  );
}

function SortableHead({
  label,
  column,
  sortBy,
  sortDir,
  onSort,
  align = "left",
}: {
  label: string;
  column: SortColumn;
  sortBy: SortColumn;
  sortDir: SortDirection;
  onSort: (col: SortColumn) => void;
  align?: "left" | "right";
}) {
  const active = sortBy === column;
  const Icon = !active ? ArrowUpDownIcon : sortDir === "asc" ? ArrowUp02Icon : ArrowDown02Icon;
  return (
    <TableHead className={align === "right" ? "text-right" : undefined}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`inline-flex items-center gap-1 font-medium text-foreground/80 hover:text-foreground ${align === "right" ? "ml-auto" : ""}`}
      >
        <span>{label}</span>
        <HugeiconsIcon icon={Icon} size={14} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </TableHead>
  );
}
