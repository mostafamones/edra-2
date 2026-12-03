import { Spark } from "@/components/shared/spark";
import { Card } from "@/components/ui/card";
import { rise } from "@/lib/rise";
import { formatMoneyMinor, type AdminLiveUsers, type AdminOverview } from "../../types";
import { signed, toneOf, total, TONES, WINDOW_KEY, type Point, type Range } from "./model";

type Stat = { label: string; value: string; change: string | null; tone: keyof typeof TONES; spark: number[] | null; versus?: string };

/** The four headline numbers, drawn like the staff home stat cards. */
export function OverviewStats({ data, range, current, live }: {
  data: AdminOverview;
  range: Range;
  current: Point[];
  live: { data: AdminLiveUsers | undefined; isPending: boolean; error: unknown };
}) {
  // MRR is summed per currency; the card shows the currency most academies pay in.
  const [mrr, ...otherCurrencies] = data.series.mrr;
  const mrrDelta = mrr ? mrr.now - mrr[WINDOW_KEY[range]] : 0;
  const newAcademies = total(current, "academies");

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
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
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

