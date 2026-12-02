import { useId, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  ArrowRight01Icon,
  Calendar03Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  LiveStreaming02Icon,
  Refresh01Icon,
} from "@hugeicons/core-free-icons";
import Link from "@/components/shared/link";
import { HeaderActions } from "@/components/shared/header-actions";
import { QueryContent } from "@/components/shared/query-content";
import { Segmented } from "@/components/shared/segmented";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import { rise } from "@/lib/rise";
import {
  adminApiHealthOptions,
  adminLiveUsersOptions,
  adminOverviewOptions,
  clearAdminQueryCache,
  isAdminDeniedError,
} from "../queries";
import { formatCairoDate, type AdminOverview } from "../types";
import { AdminAccessDeniedView, useAdminAccess } from "./shell";

type RangeDays = "7" | "30" | "90";
type TrendMetric = "sessions" | "hoursWatched" | "studentRecords" | "accounts" | "academies";

const RANGE_OPTIONS: { value: RangeDays; label: string }[] = [
  { value: "7", label: "7d" },
  { value: "30", label: "30d" },
  { value: "90", label: "90d" },
];

const TREND_OPTIONS: { value: TrendMetric; label: string }[] = [
  { value: "sessions", label: "Sessions" },
  { value: "hoursWatched", label: "Hours" },
  { value: "studentRecords", label: "Students" },
  { value: "accounts", label: "Accounts" },
  { value: "academies", label: "Academies" },
];

const TREND_CONFIG: Record<TrendMetric, { label: string; color: string }> = {
  sessions: { label: "Sessions", color: "var(--chart-1)" },
  hoursWatched: { label: "Hours watched", color: "var(--chart-2)" },
  studentRecords: { label: "Student records", color: "var(--chart-3)" },
  accounts: { label: "Accounts", color: "var(--chart-4)" },
  academies: { label: "New academies", color: "var(--chart-5)" },
};

const TONES = {
  up: "text-emerald-700 dark:text-emerald-400",
  down: "text-destructive",
  flat: "text-muted-foreground",
} as const;

function signed(delta: number, suffix = ""): string {
  const prefix = delta > 0 ? "+" : "";
  return `${prefix}${delta}${suffix}`;
}

function toneOf(delta: number): keyof typeof TONES {
  if (delta > 0) return "up";
  if (delta < 0) return "down";
  return "flat";
}

const shortDayFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: ACADEMY_TIME_ZONE,
  day: "numeric",
  month: "short",
});

function formatShortDay(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return shortDayFmt.format(new Date(Date.UTC(y, m - 1, d, 12, 0)));
}

function Sparkline({ values }: { values: number[] }) {
  const raw = useId().replace(/:/g, "");
  const points = values.map((v, index) => ({ index, v }));
  if (points.length < 2) return null;
  return (
    <ChartContainer
      config={{ v: { label: "Trend", color: "var(--chart-1)" } }}
      className="pointer-events-none absolute inset-x-0 bottom-0 h-14 w-full aspect-auto"
      aria-hidden="true"
    >
      <AreaChart data={points} margin={{ top: 6, right: 0, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id={`admin-spark-${raw}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-v)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--color-v)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <YAxis hide domain={[0, "dataMax"]} />
        <Area
          type="monotone"
          dataKey="v"
          stroke="var(--color-v)"
          strokeOpacity={0.35}
          strokeWidth={1.5}
          fill={`url(#admin-spark-${raw})`}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

export function AdminOverviewView() {
  const access = useAdminAccess();
  const queryClient = useQueryClient();
  const [academyId, setAcademyId] = useState<string | null>(null);
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [trendMetric, setTrendMetric] = useState<TrendMetric>("sessions");

  const overviewQuery = useQuery(adminOverviewOptions(access.userId, academyId, days));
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
    <div className="page-shell max-w-none space-y-5 py-[var(--page-padding-x)]">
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
          <Segmented
            label="Reporting range"
            value={String(days) as RangeDays}
            options={RANGE_OPTIONS}
            onChange={(value) => setDays(Number(value) as 7 | 30 | 90)}
          />
        </div>
      </HeaderActions>

      <div className="rise-in flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-heading text-2xl font-semibold tracking-tight">
              {selectedAcademyName ?? "Platform overview"}
            </h1>
            <Badge variant="outline" className="text-xs font-normal">Africa/Cairo</Badge>
            {overviewQuery.isFetching && !overviewQuery.isPending && (
              <Badge variant="secondary" className="text-xs font-normal">Refreshing</Badge>
            )}
          </div>
          {data && (
            <p className="text-xs text-muted-foreground tabular-nums">
              {formatCairoDate(data.periodStartDate)} – {formatCairoDate(data.periodEndDate)}
              {" · "}
              Prior: {formatCairoDate(data.previousStartDate)} – {formatCairoDate(data.previousEndDate)}
            </p>
          )}
        </div>
      </div>

      <QueryContent
        query={overviewQuery}
        label="platform overview"
        isEmpty={() => false}
        emptyTitle="No platform metrics"
      >
        {(loaded) => (
          <div className="space-y-4">
            <OverviewTopCards
              data={loaded}
              academyId={academyId}
              liveQuery={{
                data: liveQuery.data,
                isPending: liveQuery.isPending,
                isFetching: liveQuery.isFetching,
                error: liveQuery.error,
                refetch: () => void liveQuery.refetch(),
              }}
            />

            <OverviewSecondaryCards data={loaded} academyId={academyId} />

            <div className="grid gap-4 xl:grid-cols-3">
              <div className="xl:col-span-2">
                <OverviewTrendCard
                  data={loaded}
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
        )}
      </QueryContent>
    </div>
  );
}

function OverviewTopCards({
  data,
  academyId,
  liveQuery,
}: {
  data: AdminOverview;
  academyId: string | null;
  liveQuery: {
    data: { total: number; staff: number; student: number; windowSeconds: number; asOf: string } | undefined;
    isPending: boolean;
    isFetching: boolean;
    error: unknown;
    refetch: () => void;
  };
}) {
  const accountsDelta = data.accounts.periodNew - data.accounts.previousNew;
  const studentsDelta = data.studentRecords.periodNew - data.studentRecords.previousNew;
  const academiesDelta = data.academies.periodNew - data.academies.previousNew;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card className="rise-in relative isolate flex flex-col gap-1.5 overflow-hidden rounded-xl p-5 shadow-none" style={rise(1)}>
        <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <HugeiconsIcon icon={LiveStreaming02Icon} size={16} strokeWidth={1.5} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Concurrent live users</span>
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6"
                aria-label="Refresh live users"
                onClick={liveQuery.refetch}
              >
                <HugeiconsIcon icon={Refresh01Icon} size={14} strokeWidth={1.5} className={liveQuery.isFetching ? "animate-spin" : ""} aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Refresh live heartbeat window (last 2 minutes)</TooltipContent>
          </Tooltip>
        </div>

        {liveQuery.error ? (
          <div className="space-y-1">
            <span className="block font-heading text-2xl font-semibold text-destructive">Unavailable</span>
            <span className="block text-xs text-muted-foreground">Could not read live presence</span>
          </div>
        ) : liveQuery.isPending ? (
          <span className="font-heading text-3xl font-semibold tabular-nums tracking-tight text-muted-foreground">—</span>
        ) : (
          <>
            <span className="font-heading text-3xl font-semibold tabular-nums tracking-tight">
              {liveQuery.data?.total ?? 0}
            </span>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
              <span>{liveQuery.data?.staff ?? 0} staff</span>
              <span>·</span>
              <span>{liveQuery.data?.student ?? 0} student</span>
              <Badge variant="secondary" className="ml-auto text-[10px] font-normal">
                Last {Math.round((liveQuery.data?.windowSeconds ?? 120) / 60)}m
              </Badge>
            </div>
          </>
        )}
      </Card>

      <Card className="rise-in relative isolate flex flex-col gap-1.5 overflow-hidden rounded-xl p-5 shadow-none" style={rise(2)}>
        <Sparkline values={data.dailyTrend.map((d) => d.accounts)} />
        <div className="relative flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>Accounts · Current</span>
          <Badge variant="outline" className="text-[10px] font-normal">
            {academyId ? "Academy" : "Global"}
          </Badge>
        </div>
        <span className="relative font-heading text-3xl font-semibold tabular-nums tracking-tight">
          {data.accounts.currentTotal.toLocaleString()}
        </span>
        <div className="relative flex flex-wrap items-center gap-x-2 text-xs tabular-nums">
          <span className={`font-medium ${TONES[toneOf(accountsDelta)]}`}>
            +{data.accounts.periodNew} in {data.rangeDays}d ({signed(accountsDelta)} vs prior)
          </span>
          {data.accounts.scope === "academy" && (
            <span className="text-muted-foreground">
              {data.accounts.studentLinks ?? 0} linked students · {data.accounts.staffAccounts ?? 0} staff
            </span>
          )}
        </div>
      </Card>

      <Card className="rise-in relative isolate flex flex-col gap-1.5 overflow-hidden rounded-xl p-5 shadow-none" style={rise(3)}>
        <Sparkline values={data.dailyTrend.map((d) => d.studentRecords)} />
        <div className="relative flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>Student records · Current</span>
          <Badge variant="outline" className="text-[10px] font-normal">Open years</Badge>
        </div>
        <span className="relative font-heading text-3xl font-semibold tabular-nums tracking-tight">
          {data.studentRecords.currentTotal.toLocaleString()}
        </span>
        <span className={`relative text-xs font-medium tabular-nums ${TONES[toneOf(studentsDelta)]}`}>
          +{data.studentRecords.periodNew} in {data.rangeDays}d{" "}
          <span className="font-normal text-muted-foreground">
            ({signed(studentsDelta)} vs {data.studentRecords.previousNew} prior)
          </span>
        </span>
      </Card>

      <Card className="rise-in relative isolate flex flex-col gap-1.5 overflow-hidden rounded-xl p-5 shadow-none" style={rise(4)}>
        <Sparkline values={data.dailyTrend.map((d) => d.academies)} />
        <div className="relative flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>Staff &amp; academies · Current</span>
        </div>
        <div className="relative flex items-baseline gap-3">
          <span className="font-heading text-3xl font-semibold tabular-nums tracking-tight">
            {data.staff.currentTotal.toLocaleString()}
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            staff · {data.academies.currentTotal} {data.academies.currentTotal === 1 ? "academy" : "academies"}
          </span>
        </div>
        {data.staff.roleBreakdown ? (
          <div className="relative flex flex-wrap gap-x-2 text-xs text-muted-foreground tabular-nums">
            <span>{data.staff.roleBreakdown.owner} owner</span>
            <span>{data.staff.roleBreakdown.head_admin} head</span>
            <span>{data.staff.roleBreakdown.admin} admin</span>
            <span>{data.staff.roleBreakdown.instructor} instructor</span>
          </div>
        ) : (
          <span className={`relative text-xs font-medium tabular-nums ${TONES[toneOf(academiesDelta)]}`}>
            +{data.academies.periodNew} new {data.academies.periodNew === 1 ? "academy" : "academies"} in {data.rangeDays}d{" "}
            <span className="font-normal text-muted-foreground">({signed(academiesDelta)} vs prior)</span>
          </span>
        )}
      </Card>
    </div>
  );
}

function OverviewSecondaryCards({
  data,
  academyId,
}: {
  data: AdminOverview;
  academyId: string | null;
}) {
  const sessionsDelta = data.sessions.periodTotal - data.sessions.previousTotal;
  const assessmentsDelta = data.assessments.periodNew - data.assessments.previousNew;
  const hoursDelta = data.hoursWatched.previousHours === null
    ? null
    : Number((data.hoursWatched.periodHours - data.hoursWatched.previousHours).toFixed(2));
  const { coverage } = data.hoursWatched;
  const trackedAssets = coverage.trackedMuxAssets + coverage.trackedYoutubeAssets;

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
      <Card className="rise-in relative isolate flex flex-col gap-2 overflow-hidden rounded-xl p-5 shadow-none" style={rise(5)}>
        <Sparkline values={data.dailyTrend.map((d) => d.sessions)} />
        <div className="relative flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>Sessions · {data.rangeDays}d</span>
          <Badge variant="outline" className="text-[10px] font-normal">Started in period</Badge>
        </div>
        <span className="relative font-heading text-3xl font-semibold tabular-nums tracking-tight">
          {data.sessions.periodTotal.toLocaleString()}
        </span>
        <div className="relative flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
          <span className="text-muted-foreground">
            {data.sessions.live} live · {data.sessions.ended} ended
          </span>
          <span className={`font-medium ${TONES[toneOf(sessionsDelta)]}`}>
            {signed(sessionsDelta)} vs {data.sessions.previousTotal} prior
          </span>
        </div>
      </Card>

      <Card className="rise-in flex flex-col gap-2 rounded-xl p-5 shadow-none" style={rise(6)}>
        <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>Assessments · Current</span>
          <span className={`text-xs font-medium tabular-nums ${TONES[toneOf(assessmentsDelta)]}`}>
            +{data.assessments.periodNew} in {data.rangeDays}d
          </span>
        </div>
        <span className="font-heading text-3xl font-semibold tabular-nums tracking-tight">
          {data.assessments.total.toLocaleString()}
        </span>
        <div className="grid grid-cols-2 gap-2 text-xs tabular-nums text-muted-foreground">
          <div>
            <span className="font-medium text-foreground">Exams ({data.assessments.exams.total}):</span>{" "}
            {data.assessments.exams.draft} draft · {data.assessments.exams.published} published
          </div>
          <div>
            <span className="font-medium text-foreground">Assignments ({data.assessments.assignments.total}):</span>{" "}
            {data.assessments.assignments.draft} draft · {data.assessments.assignments.published} published
          </div>
        </div>
      </Card>

      <Card className="rise-in relative isolate flex flex-col gap-2 overflow-hidden rounded-xl p-5 shadow-none" style={rise(7)}>
        {data.hoursWatched.trackingStatus !== "not_started" && (
          <Sparkline values={data.dailyTrend.map((d) => d.hoursWatched)} />
        )}
        <div className="relative flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <HugeiconsIcon icon={Clock01Icon} size={15} strokeWidth={1.5} aria-hidden="true" />
            <span>Hours watched · {data.rangeDays}d</span>
          </span>
          <Badge
            variant={data.hoursWatched.trackingStatus === "active" ? "secondary" : "outline"}
            className="text-[10px] font-normal"
          >
            {data.hoursWatched.trackingStatus === "not_started"
              ? "Tracking not started"
              : data.hoursWatched.trackingStatus === "partial"
                ? "Partially tracked"
                : "Tracked"}
          </Badge>
        </div>

        {data.hoursWatched.trackingStatus === "not_started" ? (
          <div className="relative space-y-1">
            <span className="block font-heading text-2xl font-semibold text-muted-foreground">
              Not started
            </span>
            <span className="block text-xs text-muted-foreground">
              Starts {formatCairoDate(data.hoursWatched.trackingStartDateCairo)} · {trackedAssets}/{coverage.totalVideoAssets} verified assets
            </span>
          </div>
        ) : (
          <>
            <span className="relative font-heading text-3xl font-semibold tabular-nums tracking-tight">
              {data.hoursWatched.periodHours.toFixed(1)}h
            </span>
            <div className="relative space-y-0.5 text-xs tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  Since {formatCairoDate(data.hoursWatched.trackingStartDateCairo)} ·{" "}
                  {coverage.trackedMuxAssets} Mux, {coverage.trackedYoutubeAssets} YouTube tracked
                </span>
                {hoursDelta === null ? (
                  <span className="text-muted-foreground">Prior period predates tracking</span>
                ) : (
                  <span className={`font-medium ${TONES[toneOf(hoursDelta)]}`}>
                    {signed(hoursDelta, "h")} vs {data.hoursWatched.previousHours}h
                  </span>
                )}
              </div>
              {(coverage.untrackedYoutubeAssets > 0 || coverage.otherUntrackedAssets > 0) && (
                <p className="text-amber-700 dark:text-amber-400">
                  {coverage.untrackedYoutubeAssets} legacy YouTube / {coverage.otherUntrackedAssets} other video assets untracked
                </p>
              )}
              {academyId && coverage.totalVideoAssets === 0 && (
                <p className="text-muted-foreground">No video assets in this academy</p>
              )}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function OverviewTrendCard({
  data,
  metric,
  onMetricChange,
}: {
  data: AdminOverview;
  metric: TrendMetric;
  onMetricChange: (metric: TrendMetric) => void;
}) {
  const series = useMemo(
    () => data.dailyTrend.map((point) => ({
      ...point,
      label: formatShortDay(point.date),
      value: point[metric],
    })),
    [data.dailyTrend, metric],
  );

  const meta = TREND_CONFIG[metric];
  const chartConfig = { value: { label: meta.label, color: meta.color } } satisfies ChartConfig;
  const total = series.reduce((acc, row) => acc + Number(row.value), 0);
  const notStarted = metric === "hoursWatched" && data.hoursWatched.trackingStatus === "not_started";

  return (
    <Card className="h-full min-w-0 gap-4 rounded-xl pb-4 shadow-none">
      <div className="flex flex-wrap items-start justify-between gap-3 px-6 pt-5">
        <div className="space-y-1">
          <h2 className="text-sm text-muted-foreground">{meta.label} · Daily Cairo trend</h2>
          <p className="font-heading text-3xl font-semibold tabular-nums tracking-tight">
            {notStarted ? "—" : metric === "hoursWatched" ? `${total.toFixed(1)}h` : total.toLocaleString()}
          </p>
        </div>
        <Segmented
          label="Trend series"
          value={metric}
          options={TREND_OPTIONS}
          onChange={onMetricChange}
        />
      </div>

      {notStarted ? (
        <div className="flex h-64 flex-col items-center justify-center gap-2 px-6 text-center text-sm text-muted-foreground">
          <HugeiconsIcon icon={Calendar03Icon} size={24} strokeWidth={1.5} aria-hidden="true" />
          <span>Playback tracking starts {formatCairoDate(data.hoursWatched.trackingStartDateCairo)}</span>
        </div>
      ) : (
        <ChartContainer
          config={chartConfig}
          className="aspect-auto h-72 w-full px-3"
          role="img"
          aria-label={`${meta.label} daily trend in Africa/Cairo`}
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
                    <span className="font-medium">{formatCairoDate(row.date)}</span>
                    <span className="flex items-center justify-between gap-4">
                      <span className="text-muted-foreground">{meta.label}</span>
                      <span className="font-medium tabular-nums">
                        {metric === "hoursWatched" ? `${Number(row.value).toFixed(2)}h` : row.value}
                      </span>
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
    </Card>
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
    <Card className="h-full min-w-0 gap-0 rounded-xl py-0 shadow-none">
      <div className="flex items-center justify-between gap-2 border-b px-5 py-4">
        <h2 className="font-heading text-sm font-semibold">Needs attention</h2>
        {items.length > 0 && (
          <Badge variant="secondary" className="tabular-nums">{items.length}</Badge>
        )}
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 px-5 py-10 text-center text-sm text-muted-foreground">
          <HugeiconsIcon icon={CheckmarkCircle02Icon} size={24} strokeWidth={1.5} aria-hidden="true" />
          <span>No open billing or error alerts</span>
        </div>
      ) : (
        <ul className="divide-y">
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
                <Link href={href} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/40">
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
        <div className="mt-auto border-t px-5 py-3">
          <Alert className="border-none bg-transparent p-0">
            <AlertTitle className="text-xs font-medium">Hours watched coverage</AlertTitle>
            <AlertDescription className="text-xs text-muted-foreground">
              Started {formatCairoDate(data.hoursWatched.trackingStartDateCairo)} · prior unique-range progress is excluded.
            </AlertDescription>
          </Alert>
        </div>
      )}
    </Card>
  );
}
