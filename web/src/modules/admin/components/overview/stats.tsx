import { Spark } from "@/components/shared/spark";
import { Card } from "@/components/ui/card";
import { rise } from "@/lib/rise";
import { formatCairoDate, formatMoneyMinor, type AdminLiveUsers, type AdminOverview } from "../../types";
import { hours, signed, toneOf, total, TONES, WINDOW_KEY, type Point, type Range } from "./model";

type Stat = { label: string; value: string; change: string | null; tone: keyof typeof TONES; spark: number[] | null; versus?: string };

/** The five headline numbers, drawn like the staff home stat cards. */
export function OverviewStats({ data, range, current, previous, live }: {
  data: AdminOverview;
  range: Range;
  current: Point[];
  previous: Point[];
  live: { data: AdminLiveUsers | undefined; isPending: boolean; error: unknown };
}) {
  // MRR is summed per currency; the card shows the currency most academies pay in.
  const [mrr, ...otherCurrencies] = data.series.mrr;
  const mrrDelta = mrr ? mrr.now - mrr[WINDOW_KEY[range]] : 0;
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
      label: "Active accounts",
      value: data.series.activeAccounts[WINDOW_KEY[range]].toLocaleString(),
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
      versus: "",
    },
    {
      label: "MRR",
      value: mrr ? formatMoneyMinor(mrr.now, mrr.currency) : "—",
      change: !mrr ? "No billing plans" : otherCurrencies.length > 0
        ? `+ ${otherCurrencies.map((row) => formatMoneyMinor(row.now, row.currency)).join(" · ")}`
        : `${mrrDelta > 0 ? "+" : mrrDelta < 0 ? "−" : "+"}${formatMoneyMinor(Math.abs(mrrDelta), mrr.currency)}`,
      tone: mrr && otherCurrencies.length === 0 ? toneOf(mrrDelta) : "flat",
      spark: null,
    },
    {
      label: "Hours watched",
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
              {stat.change && stat.spark && stat.versus !== "" && <span className="font-normal text-muted-foreground"> {stat.versus ?? "vs prior period"}</span>}
            </span>
          </div>
        </Card>
      ))}
    </div>
  );
}

