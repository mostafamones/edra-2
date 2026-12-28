import type { ExamAction, ExamOverview, ExamReview, ExamTerminal } from "../../api/exams.ts";

/**
 * Pure view state for the exam overview (docs/exams.md#overview). Opening the overview never starts anything:
 * `primary` is the only way into an attempt and the UI calls `flow.start()` for it explicitly.
 */
export type OverviewView = Readonly<{
  /** The explicit entry button, or null when there is nothing to enter. */
  primary: "start" | "resume" | null;
  action: ExamAction;
  /** The attempt's own end time (individual deadline or actual closure, whichever is first). */
  cutoffAt: string | null;
  /** A final submission was received (online or physical). */
  received: boolean;
  /** The current official total, when published. Corrections replace it; never a breakdown. */
  result: ExamOverview["result"];
  /** Worth asking the review endpoint: it alone decides (and relocks) what is shown. */
  reviewMayBeAvailable: boolean;
  /** "Awaiting result" when received without an official total. */
  awaitingResult: boolean;
}>;

export function overviewView(overview: ExamOverview): OverviewView {
  const received = overview.submission !== null || overview.action === "submitted";
  const live = overview.attempt && !overview.attempt.finalizedAt && !overview.attempt.superseded;
  const active = !received && !examClosed(overview);
  const primary = overview.action === "start" || overview.action === "resume" ? overview.action : null;
  return {
    primary: active ? primary : null,
    action: overview.action,
    cutoffAt: active && primary === "resume" && live ? overview.attempt!.cutoffAt : null,
    received,
    result: overview.result,
    reviewMayBeAvailable: received,
    awaitingResult: received && overview.result === null,
  };
}

export function examClosed({ phase }: Pick<ExamOverview, "phase">): boolean {
  return phase === "closed" || phase === "archived";
}

export function reviewEligible(overview: ExamOverview | null): boolean {
  return !!overview && !!overview.submission && !!overview.result && examClosed(overview);
}

/** `h:mm:ss` or `m:ss`, rounded up so a positive remainder never shows 0:00. Negative is 0:00. */
export function formatRemaining(ms: number | null): string {
  if (ms === null) return "";
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Review truth table outcome for the UI: never infer availability from the overview alone. */
export function reviewView(review: ExamReview) {
  if (review.status === "available") return { kind: "available" as const, parts: review.parts, notes: review.notes, source: review.source };
  return { kind: "locked" as const, reason: review.reason };
}

// ---------------------------------------------------------------------------------------------
// Overview and receipt copy (Cairo academy time, matching Work).

const ZONE = "Africa/Cairo";
const DAY = new Intl.DateTimeFormat("sv-SE", { timeZone: ZONE });
const CLOCK_12 = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", minute: "2-digit", hour12: true });
const CLOCK_24 = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const DATE = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, day: "numeric", month: "short" });
const LONG_DAY = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, weekday: "short", day: "numeric", month: "short" });

const clock = (date: string, hour12 = true) =>
  (hour12 ? CLOCK_12 : CLOCK_24).format(Date.parse(date)).replace(/[\u202f\u00a0]/g, " ");
const dayOffset = (date: string, now: string) => Math.round((Date.parse(DAY.format(Date.parse(date))) - Date.parse(DAY.format(Date.parse(now)))) / 86_400_000);

/** A time alone on the academy's current day, otherwise its date and time: `9:36 PM` / `21:36` or `14 Dec, 9:36 PM` / `14 Dec, 21:36`. */
export function moment(date: string, now: string, hour12 = true): string {
  return dayOffset(date, now) === 0 ? clock(date, hour12) : `${DATE.format(Date.parse(date))}, ${clock(date, hour12)}`;
}

/** `9:00–10:00 PM` (keeping both meridiems when they differ), or `21:00–22:00` in 24-hour mode. */
export function timeRange(from: string, to: string, hour12 = true): string {
  const [start, end] = [clock(from, hour12), clock(to, hour12)];
  if (!hour12) return `${start}–${end}`;
  const [startTime, startHalf] = start.split(" ");
  return startHalf === end.split(" ")[1] ? `${startTime}–${end}` : `${start}–${end}`;
}

/** The overview's start window row: `Start today · 9:00–10:00 PM`, or the single known bound. */
export function startWindow(
  overview: Pick<ExamOverview, "opensAt" | "closesAt" | "serverNow">,
  hour12 = true,
): { label: string; value: string; range?: { from: string; to: string } } | null {
  const { opensAt, closesAt, serverNow } = overview;
  if (opensAt && closesAt && dayOffset(opensAt, serverNow) === dayOffset(closesAt, serverNow)) {
    const offset = dayOffset(opensAt, serverNow);
    const day = offset === 0 ? "today" : offset === 1 ? "tomorrow" : LONG_DAY.format(Date.parse(opensAt));
    return { label: `Start ${day}`, value: timeRange(opensAt, closesAt, hour12) };
  }
  if (opensAt && closesAt) {
    const from = moment(opensAt, serverNow, hour12);
    const to = moment(closesAt, serverNow, hour12);
    return { label: "Start window", value: `${from} – ${to}`, range: { from, to } };
  }
  if (closesAt) return { label: "Last start", value: moment(closesAt, serverNow, hour12) };
  if (opensAt) return { label: "Opens", value: moment(opensAt, serverNow, hour12) };
  return null;
}

/** The timer and departure policy shown under the instructions. */
export function examPolicy(overview: Pick<ExamOverview, "timeLimitMinutes" | "actualClosesAt" | "serverNow">, hour12 = true): string[] {
  const close = overview.actualClosesAt && moment(overview.actualClosesAt, overview.serverNow, hour12);
  const timer =
    overview.timeLimitMinutes != null
      ? close
        ? `The timer keeps running if you leave. Your saved answers are submitted when time runs out or the exam closes at ${close}, whichever comes first.`
        : "The timer keeps running if you leave. Your saved answers are submitted when time runs out."
      : close
        ? `Your saved answers are submitted when the exam closes at ${close}.`
        : null;
  const departures = "You get two warnings for leaving the exam. The third departure submits your saved answers.";
  return timer ? [timer, departures] : [departures];
}

export function entrySchedule(overview: ExamOverview, hour12 = true) {
  const { primary, cutoffAt } = overviewView(overview);
  const upcoming = !examClosed(overview) && overview.action === "not_yet_open";
  return {
    timing: cutoffAt ? { label: "Ends", value: moment(cutoffAt, overview.serverNow, hour12) } : primary === "start" || upcoming ? startWindow(overview, hour12) : null,
    policy: primary || upcoming ? examPolicy(overview, hour12) : [],
  };
}

export function receiptView(overview: ExamOverview | null, terminal: ExamTerminal | null, hour12 = true) {
  const terminalIsCurrent = terminal && (!overview || Date.parse(terminal.serverNow) >= Date.parse(overview.serverNow));
  const now = terminalIsCurrent ? terminal.serverNow : overview?.serverNow ?? terminal?.serverNow;
  const submission = terminalIsCurrent ? terminal.submission ?? overview?.submission : overview?.submission ?? terminal?.submission;
  if (!submission || !now) return null;
  const closesAt = overview?.actualClosesAt;
  const closed = (overview && examClosed(overview)) || submission.reason === "window_closed" ||
    (terminalIsCurrent && closesAt && Date.parse(closesAt) <= Date.parse(now));
  const closure = closed ? "Closed" : closesAt ? `Closes at ${moment(closesAt, now, hour12)}` : null;
  return { submission, now, closure };
}

/** A decimal score without trailing zeros: `8.50` → `8.5`, `10.00` → `10`. */
export function points(value: string): string {
  return value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value;
}

/** The published official total as a whole percentage of the maximum; null when the maximum is zero. */
export function scoreView(result: Pick<NonNullable<ExamOverview["result"]>, "total" | "maxScore">) {
  const total = Number(result.total);
  const max = Number(result.maxScore);
  const ratio = max > 0 && Number.isFinite(total) ? Math.min(1, Math.max(0, total / max)) : null;
  return { ratio, percent: ratio === null ? null : Math.round(ratio * 100), total: points(result.total), max: points(result.maxScore) };
}

/** Why answer review is locked on the receipt (review truth table), or null when it may be checked. */
export function reviewLock(
  overview: Pick<ExamOverview, "result" | "phase" | "actualClosesAt" | "serverNow">,
  hour12 = true,
): string | null {
  if (!overview.result) return "Waiting for your full result";
  if (examClosed(overview)) return null;
  return overview.actualClosesAt ? `Waiting for solutions at ${moment(overview.actualClosesAt, overview.serverNow, hour12)}` : "Waiting for the exam to close";
}

/** The review endpoint's own reason when it refuses a review the overview allowed. */
export const reviewUnavailable: Record<Extract<ExamReview, { status: "unavailable" }>["reason"], string> = {
  not_submitted: "Answer review isn’t available",
  awaiting_closure: "Waiting for the exam to close",
  awaiting_result: "Waiting for your full result",
};
