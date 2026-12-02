import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  ArrowRight01Icon,
  Calendar03Icon,
  CheckmarkCircle02Icon,
} from "@hugeicons/core-free-icons";
import Link from "@/components/shared/link";
import { HeaderActions } from "@/components/shared/header-actions";
import { QueryContent } from "@/components/shared/query-content";
import { Segmented } from "@/components/shared/segmented";
import { Spark } from "@/components/shared/spark";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import { rise } from "@/lib/rise";
import {
  adminApiHealthOptions,
  adminLiveUsersOptions,
  adminOverviewOptions,
  clearAdminQueryCache,
  isAdminDeniedError,
} from "../queries";
import { formatCairoDate, type AdminLiveUsers, type AdminOverview } from "../types";
import { AdminSection } from "./section";
import { AdminAccessDeniedView, useAdminAccess } from "./shell";

type Range = "24h" | "7d" | "30d" | "90d";
type TrendMetric = "sessions" | "hoursWatched" | "accounts" | "studentRecords" | "academies" | "assessments";
type Point = { label: string; date: string; sessions: number; accounts: number; studentRecords: number; academies: number; assessments: number; hoursWatched: number | null };

const RANGE_OPTIONS: { value: Range; label: string }[] = [
  { value: "24h", label: "24h" },
  { value: "7d", label: "7d" },
  { value: "30d", label: "30d" },
  { value: "90d", label: "90d" },
];
const RANGE_DAYS = { "7d": 7, "30d": 30, "90d": 90 } as const;
const PRIOR_LABEL: Record<Range, string> = { "24h": "vs prior 24h", "7d": "vs prior 7 days", "30d": "vs prior 30 days", "90d": "vs prior 90 days" };
const ACTIVE_KEY = { "24h": "d1", "7d": "d7", "30d": "d30", "90d": "d90" } as const;

const TREND_OPTIONS: { value: TrendMetric; label: string }[] = [
  { value: "sessions", label: "Sessions" },
  { value: "hoursWatched", label: "Hours" },
  { value: "accounts", label: "Accounts" },
  { value: "studentRecords", label: "Students" },
  { value: "academies", label: "Academies" },
  { value: "assessments", label: "Assessments" },
];

const TREND_CONFIG: Record<TrendMetric, { label: string; color: string }> = {
  sessions: { label: "Sessions", color: "var(--chart-1)" },
  hoursWatched: { label: "Hours watched", color: "var(--chart-2)" },
  accounts: { label: "New accounts", color: "var(--chart-3)" },
  studentRecords: { label: "New student records", color: "var(--chart-4)" },
  academies: { label: "New academies", color: "var(--chart-5)" },
  assessments: { label: "New assessments", color: "var(--chart-1)" },
};

const TONES = {
  up: "text-emerald-700 dark:text-emerald-400",
  down: "text-destructive",
  flat: "text-muted-foreground",
} as const;

const signed = (delta: number, suffix = "") => `${delta > 0 ? "+" : ""}${delta}${suffix}`;
const toneOf = (delta: number): keyof typeof TONES => (delta > 0 ? "up" : delta < 0 ? "down" : "flat");
const total = (points: Point[], key: TrendMetric) => points.reduce((sum, point) => sum + (point[key] ?? 0), 0);
const hours = (value: number) => Math.round(value * 10) / 10;

const shortDayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short" });
const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, hour: "2-digit", minute: "2-digit" });

function formatShortDay(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return shortDayFmt.format(new Date(Date.UTC(y, m - 1, d, 12, 0)));
}

/** The selected window and the one before it, cut from the single 180-day/48-hour fetch. */
function windows(series: AdminOverview["series"], range: Range): { current: Point[]; previous: Point[] } {
  if (range === "24h") {
    // Playback is stored per Cairo day, so hourly points carry no hours watched.
    const hourly = series.hourly.map((row) => ({ ...row, date: row.hour, label: hourFmt.format(new Date(row.hour)), hoursWatched: null }));
    return { current: hourly.slice(-24), previous: hourly.slice(-48, -24) };
  }
  const days = RANGE_DAYS[range];
  const daily = series.daily.map((row) => ({ ...row, label: formatShortDay(row.date) }));
  return { current: daily.slice(-days), previous: daily.slice(-2 * days, -days) };
}

export function AdminOverviewView() {
  const access = useAdminAccess();
  const queryClient = useQueryClient();
  const [academyId, setAcademyId] = useState<string | null>(null);
  const [range, setRange] = useState<Range>("30d");
  const [trendMetric, setTrendMetric] = useState<TrendMetric>("sessions");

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
                <div className="xl:col-span-2">
                  <OverviewTrendCard
                    data={loaded}
                    range={range}
                    current={current}
                    previous={previous}
                    metric={trendMetric}
                    onMetricChange={setTrendMetric}
                  />
                </div>
                <div className="xl:col-span-1">
                  <OverviewAttentionCard
                    data={loaded}
                    apiSpike={apiSpikeQuery.data && apiSpikeQuery.data.state !== "unconfigured" && apiSpikeQuery.data.state !== "unavailable"
                      ? apiSpikeQuery.data.headline
                      : null}
                  />
                </div>
              </div>
            </div>
          );
        }}
      </QueryContent>
    </div>
  );
}

type Stat = { label: string; value: string; change: string | null; tone: keyof typeof TONES; spark: number[] | null; versus?: string };

/** The five headline numbers, drawn like the staff home stat cards. */
function OverviewStats({ data, range, current, previous, live }: {
  data: AdminOverview;
  range: Range;
  current: Point[];
  previous: Point[];
  live: { data: AdminLiveUsers | undefined; isPending: boolean; error: unknown };
}) {
  const sessions = total(current, "sessions");
  const sessionsDelta = sessions - total(previous, "sessions");
  const newAcademies = total(current, "academies");
  const trackingStart = data.hoursWatched.trackingStartDateCairo;
  // Hours come from daily rows; the 24h view reads today against yesterday.
  const days = data.series.daily;
  const hourWindow = range === "24h" ? days.slice(-1) : current;
  const hourPrior = range === "24h" ? days.slice(-2, -1) : previous;
  const watched = hours(hourWindow.reduce((sum, row) => sum + (row.hoursWatched ?? 0), 0));
  const watchedDelta = hours(watched - hourPrior.reduce((sum, row) => sum + (row.hoursWatched ?? 0), 0));
  const notStarted = data.series.today < trackingStart;
  const priorTracked = hourPrior.length > 0 && hourPrior[0].date >= trackingStart;

  const stats: Stat[] = [
    {
      label: "Live users",
      value: live.error ? "—" : live.isPending ? "—" : String(live.data?.total ?? 0),
      change: live.error ? "Unavailable" : live.data ? `${live.data.staff} staff · ${live.data.student} students` : null,
      tone: "flat",
      spark: null,
    },
    {
      label: `Active accounts · ${range}`,
      value: data.series.activeAccounts[ACTIVE_KEY[range]].toLocaleString(),
      change: `of ${data.series.activeAccounts.total.toLocaleString()} accounts`,
      tone: "flat",
      spark: null,
    },
    {
      label: "Academies",
      value: data.academies.currentTotal.toLocaleString(),
      change: `${signed(newAcademies)} new`,
      tone: toneOf(newAcademies),
      spark: current.map((point) => point.academies),
      versus: `in ${range}`,
    },
    {
      label: `Sessions · ${range}`,
      value: sessions.toLocaleString(),
      change: signed(sessionsDelta),
      tone: toneOf(sessionsDelta),
      spark: current.map((point) => point.sessions),
    },
    {
      label: range === "24h" ? "Hours watched · today" : `Hours watched · ${range}`,
      value: notStarted ? "—" : `${watched.toFixed(1)}h`,
      change: notStarted ? `Starts ${formatCairoDate(trackingStart)}` : priorTracked ? signed(watchedDelta, "h") : null,
      tone: notStarted ? "flat" : toneOf(watchedDelta),
      spark: notStarted || range === "24h" ? null : current.map((point) => point.hoursWatched ?? 0),
      versus: range === "24h" ? "vs yesterday" : undefined,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
      {stats.map((stat, index) => (
        <Card key={index} className="rise-in gap-0 rounded-xl p-0 shadow-none" style={rise(index + 1)}>
          <div className="relative isolate flex flex-col gap-1.5 overflow-hidden rounded-xl p-5">
            {stat.spark && <Spark values={stat.spark} />}
            <span className="relative text-sm text-muted-foreground">{stat.label}</span>
            <span className="relative block font-heading text-3xl font-semibold tabular-nums tracking-tight">{stat.value}</span>
            <span className={`relative block h-4 text-xs font-medium tabular-nums ${TONES[stat.tone]}`}>
              {stat.change}
              {stat.change && stat.spark && <span className="font-normal text-muted-foreground"> {stat.versus ?? PRIOR_LABEL[range]}</span>}
            </span>
          </div>
        </Card>
      ))}
    </div>
  );
}

function OverviewTrendCard({
  data,
  range,
  current,
  previous,
  metric,
  onMetricChange,
}: {
  data: AdminOverview;
  range: Range;
  current: Point[];
  previous: Point[];
  metric: TrendMetric;
  onMetricChange: (metric: TrendMetric) => void;
}) {
  const meta = TREND_CONFIG[metric];
  const chartConfig = { value: { label: meta.label, color: meta.color } } satisfies ChartConfig;
  const series = current.map((point) => ({ ...point, value: point[metric] ?? 0 }));
  const sum = total(current, metric);
  const delta = sum - total(previous, metric);
  const hourly = metric === "hoursWatched" && range === "24h";
  const notStarted = metric === "hoursWatched" && data.series.today < data.hoursWatched.trackingStartDateCairo;
  const format = (value: number) => (metric === "hoursWatched" ? `${hours(value).toFixed(1)}h` : value.toLocaleString());

  return (
    <AdminSection
      title="Trend"
      action={<Segmented label="Trend series" value={metric} options={TREND_OPTIONS} onChange={onMetricChange} />}
    >
      <div className="flex flex-col gap-4 pb-4">
        <div className="space-y-0.5 px-4 pt-4">
          <span className="block text-sm text-muted-foreground">{meta.label} · {range}</span>
          <p className="flex items-baseline gap-2 font-heading text-2xl font-semibold tabular-nums tracking-tight">
            {notStarted || hourly ? "—" : format(sum)}
            {!notStarted && !hourly && (
              <span className={`text-xs font-medium ${TONES[toneOf(delta)]}`}>
                {metric === "hoursWatched" ? signed(hours(delta), "h") : signed(delta)}
                <span className="font-normal text-muted-foreground"> {PRIOR_LABEL[range]}</span>
              </span>
            )}
          </p>
        </div>

        {notStarted || hourly ? (
          <div className="flex h-64 flex-col items-center justify-center gap-2 px-6 text-center text-sm text-muted-foreground">
            <HugeiconsIcon icon={Calendar03Icon} size={24} strokeWidth={1.5} aria-hidden="true" />
            <span>
              {notStarted
                ? `Playback tracking starts ${formatCairoDate(data.hoursWatched.trackingStartDateCairo)}`
                : "Playback is recorded per day; choose 7d or longer"}
            </span>
          </div>
        ) : (
          <ChartContainer
            config={chartConfig}
            className="aspect-auto h-64 w-full px-3"
            role="img"
            aria-label={`${meta.label} trend in Africa/Cairo`}
          >
            <AreaChart data={series} margin={{ left: 6, right: 16, top: 8, bottom: 0 }}>
              <defs>
                <linearGradient id={`admin-trend-${metric}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-value)" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="var(--color-value)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <YAxis allowDecimals={metric === "hoursWatched"} tickLine={false} axisLine={false} width={38} tick={{ fontSize: 11 }} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={20} tick={{ fontSize: 11 }} />
              <ChartTooltip
                cursor={{ stroke: "var(--border)" }}
                content={({ active, payload }) => {
                  const row = payload?.[0]?.payload as (typeof series)[number] | undefined;
                  if (!active || !row) return null;
                  return (
                    <div className="grid min-w-36 gap-1 rounded-lg border bg-background px-3 py-2 text-xs shadow-xl">
                      <span className="font-medium">{range === "24h" ? row.label : formatCairoDate(row.date)}</span>
                      <span className="flex items-center justify-between gap-4">
                        <span className="text-muted-foreground">{meta.label}</span>
                        <span className="font-medium tabular-nums">{format(row.value)}</span>
                      </span>
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke="var(--color-value)"
                strokeWidth={1.75}
                fill={`url(#admin-trend-${metric})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ChartContainer>
        )}
      </div>
    </AdminSection>
  );
}

function OverviewAttentionCard({
  data,
  apiSpike,
}: {
  data: AdminOverview;
  apiSpike: { requestCount: number; errorRate: number; errors5xx: number } | null;
}) {
  const items = useMemo(() => {
    const list = [...data.attention];
    if (apiSpike && apiSpike.requestCount >= 10 && (apiSpike.errorRate >= 0.05 || apiSpike.errors5xx >= 5)) {
      list.unshift({
        kind: "api_error_spike",
        academyId: null,
        academyName: "API Health",
        detail: `${(apiSpike.errorRate * 100).toFixed(1)}% error rate (${apiSpike.errors5xx} 5xx)`,
      });
    }
    return list;
  }, [apiSpike, data.attention]);

  return (
    <AdminSection
      title="Needs attention"
      action={items.length > 0 ? <Badge variant="secondary" className="tabular-nums">{items.length}</Badge> : undefined}
    >

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 px-5 py-10 text-center text-sm text-muted-foreground">
          <HugeiconsIcon icon={CheckmarkCircle02Icon} size={24} strokeWidth={1.5} aria-hidden="true" />
          <span>No open billing or error alerts</span>
        </div>
      ) : (
        <ul className="divide-y divide-border/60">
          {items.map((item, idx) => {
            const href = item.kind === "api_error_spike"
              ? "/api-health"
              : item.academyId
                ? `/customers/${item.academyId}`
                : "/customers";
            const label = item.kind === "missing_billing_quantity"
              ? "Missing billing quantity"
              : item.kind === "overdue_follow_up"
                ? "Follow-up due"
                : "API errors elevated";
            return (
              <li key={`${item.kind}-${item.academyId ?? idx}`}>
                <Link href={href} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300">
                    <HugeiconsIcon icon={Alert02Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{item.academyName ?? label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{label} · {item.detail}</span>
                  </span>
                  <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.5} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {data.hoursWatched.trackingStatus !== "active" && (
        <div className="border-t border-border/60 px-4 py-3">
          <Alert className="border-none bg-transparent p-0">
            <AlertTitle className="text-xs font-medium">Hours watched coverage</AlertTitle>
            <AlertDescription className="text-xs text-muted-foreground">
              Started {formatCairoDate(data.hoursWatched.trackingStartDateCairo)} · prior unique-range progress is excluded.
            </AlertDescription>
          </Alert>
        </div>
      )}
    </AdminSection>
  );
}
