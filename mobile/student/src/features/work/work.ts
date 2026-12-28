import type { Call, Editor, Part, Question, WorkPage, WorkService } from "../../api/work.ts";
export type WorkTarget = { academyId: string } & ({ assignmentId: string } | { examId: string });
export type WorkOrigin = "Home" | "Lesson" | "Work" | "Results" | "Search";
export const reasons: Record<string, string> = {
  submitted: "Submitted",
  result_announced: "Result published",
  assignment_closed: "Assignment closed",
  online_unavailable: "Online submission unavailable",
  not_recipient: "Assignment unavailable",
  in_person_disabled: "In-person work only",
  entitlement_required: "Lesson access required",
};
export const availability = {
  start: "Open",
  resume: "In progress",
  submitted: "Submitted",
  not_yet_open: "Upcoming",
  no_new_starts: "No new starts",
  ineligible: "Not eligible",
  unavailable: "Unavailable",
};
const zone = "Africa/Cairo";
const calendarDay = new Intl.DateTimeFormat("sv-SE", { timeZone: zone });
const weekday = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short" });
const clock12 = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true });
const clock24 = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export function workStamp(date: string, now: number, hour12 = true) {
  const instant = Date.parse(date);
  const local = calendarDay.format(instant);
  if (Math.abs(Date.parse(local) - Date.parse(calendarDay.format(now))) >= 7 * 86_400_000) {
    return `${local.slice(8, 10)}/${local.slice(5, 7)}`;
  }
  const time = hour12 ? clock12.format(instant).replace(/\s/g, "").toLowerCase() : clock24.format(instant);
  return `${weekday.format(instant)} ${time}`;
}
export const dateLabel = (date: string, hour12 = true) =>
  new Date(date).toLocaleString("en-GB", {
    timeZone: zone,
    day: "numeric",
    month: "short",
    hour: hour12 ? "numeric" : "2-digit",
    minute: "2-digit",
    ...(hour12 ? { hour12: true } : { hourCycle: "h23" }),
  });
const weekdayLong = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long" });
const dayMonth = new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short" });
const WEEK_MS = 7 * 86_400_000;
const DAY_MS = 86_400_000;

function utcDayMs(instant: number): number {
  return Date.parse(calendarDay.format(instant));
}

function workGroup(date: string | null, now: number, overdue: boolean, inPersonOnly: boolean): string {
  if (!date) return inPersonOnly ? "In-person work only" : "No date";
  if (overdue) return "Overdue";
  const todayMs = utcDayMs(now);
  const targetMs = utcDayMs(Date.parse(date));
  const deltaDays = Math.round((targetMs - todayMs) / DAY_MS);
  if (deltaDays === 0) return "Today";
  if (deltaDays === 1) return "Tomorrow";
  if (deltaDays > 1 && deltaDays < 7) return weekdayLong.format(targetMs);
  if (deltaDays >= 7 && deltaDays < 14) return "Next week";
  if (deltaDays >= 14) {
    const bucket = Math.floor(deltaDays / 7);
    const startMs = todayMs + bucket * WEEK_MS;
    const endMs = startMs + 6 * DAY_MS;
    return `${dayMonth.format(startMs)} - ${dayMonth.format(endMs)}`;
  }
  // Past dates: group into rolling 7-day ranges like "28 Nov - 21 Nov".
  const weeksAgo = Math.floor((todayMs - targetMs - 1) / WEEK_MS) + 1;
  const endMs = todayMs - (weeksAgo - 1) * WEEK_MS - DAY_MS;
  const startMs = endMs - 6 * DAY_MS;
  return `${dayMonth.format(endMs)} - ${dayMonth.format(startMs)}`;
}

/** Show a date only when there is a start window to act on. */
export function examDate(e: Pick<WorkPage["exams"][number], "action" | "opensAt" | "closesAt">, hour12 = true) {
  const opening = e.action === "not_yet_open",
    date = opening ? e.opensAt : e.action === "start" ? e.closesAt : null;
  return { date, label: date ? `${opening ? "Opens" : "Last start"} ${dateLabel(date, hour12)}` : "" };
}
export async function allWork(service: WorkService, call: Call) {
  const assignments = new Map<string, WorkPage["assignments"][number]>(),
    exams = new Map<string, WorkPage["exams"][number]>();
  for (let page = 1; page <= 4000; page++) {
    if (call.signal.aborted || !call.scope.isActive) throw Error();
    const r = await service.list(call, page);
    const count = assignments.size + exams.size;
    for (const a of r.assignments) assignments.set(a.id, a);
    for (const e of r.exams) exams.set(e.id, e);
    if (!r.hasMore) return { assignments: [...assignments.values()], exams: [...exams.values()] };
    if (count === assignments.size + exams.size) break;
  }
  throw Error("Incomplete Work list");
}
export function workRows(academy: { id: string; name: string }, page: Omit<WorkPage, "hasMore">, now: number, hour12 = true) {
  return [
    ...page.assignments
      .filter((a) => {
        const submitted = !!(a.receipt || a.result);
        // Omit unsubmitted assignments that are closed and can no longer be solved.
        if (!submitted && a.blockedReason === "assignment_closed") return false;
        return true;
      })
      .map((a) => {
      const date = a.receipt?.submittedAt ?? a.result?.publishedAt ?? a.dueAt,
        submitted = !!(a.receipt || a.result),
        late = !!a.dueAt && Date.parse(a.dueAt) < now && !submitted && a.canEdit,
        inPersonOnly = !date && a.blockedReason === "in_person_disabled";
      const status = a.result
        ? `${a.result.total} / ${a.result.maxScore}`
        : a.receipt
          ? a.receipt.late
            ? "Submitted late"
            : "Submitted"
          : a.blockedReason
            ? (reasons[a.blockedReason] ?? "Unavailable")
            : a.started
              ? "In progress"
              : "";
      return {
        target: { academyId: academy.id, assignmentId: a.id },
        type: "Assignment",
        title: a.title,
        submitted,
        date,
        inPersonOnly,
        group: workGroup(date, now, late, inPersonOnly),
        stamp: date ? workStamp(date, now, hour12) : inPersonOnly ? "" : status || "No deadline",
        academy: academy.name,
        info: [status, date && `${submitted ? "" : "Due "}${dateLabel(date, hour12)}`].filter(Boolean).join(" · "),
      };
    }),
    ...page.exams.map((e) => {
      const submitted = e.action === "submitted",
        { date, label } = examDate(e, hour12);
      return {
        target: { academyId: academy.id, examId: e.id },
        type: "Exam",
        title: e.title,
        submitted,
        date,
        inPersonOnly: false,
        group: workGroup(date, now, false, false),
        stamp: date ? workStamp(date, now, hour12) : availability[e.action],
        academy: academy.name,
        info: [availability[e.action], label].filter(Boolean).join(" · "),
      };
    }),
  ];
}
export type Row = ReturnType<typeof workRows>[number];
export function sorted(rows: Row[], submitted: boolean, type: string) {
  return rows
    .filter((r) => r.submitted === submitted && (type === "All types" || type === r.type))
    .sort(
      (a, b) =>
        Number(b.group === "Overdue") - Number(a.group === "Overdue") ||
        (!a.date ? Number(!!b.date) : !b.date ? -1 : Date.parse(b.date) - Date.parse(a.date)),
    );
}
export function mode(p: Part) {
  return p.kind === "file_upload" ? (p.mode ?? (p.responseMode === "typed" ? "text" : "files")) : null;
}
/** Written Work accepts uploads in both modes: files mode only files, text mode text beside files. */
export const uploads = (p: Part) => p.kind === "file_upload";
/** Accepted files of a part. */
export const attached = (d: Pick<Editor, "files">, p: Part) => d.files.filter((f) => f.partId === p.id && f.state === "complete").length;
export const answerable = (p: Part) => p.questions.filter((q) => !q.excluded);
/** A saved choice or nonblank text answers a question; an accepted file answers every question of its Written Work part. */
export function answered(d: Editor, p: Part, id: string) {
  return (mode(p) !== "files" && !!d.answers[id]?.trim()) || (uploads(p) && attached(d, p) > 0);
}
/** One step per answerable question; a files-mode part (or a part with nothing answerable) is a single step. */
export type Step = { part: Part; question?: Question };
export function steps(parts: Part[]): Step[] {
  return parts.flatMap((part) =>
    mode(part) === "files" || !answerable(part).length ? [{ part }] : answerable(part).map((question) => ({ part, question })),
  );
}
/** Whether the step is one response in the totals. A files-mode part counts once even without questions. */
export const counted = (s: Step) => !!s.question || mode(s.part) === "files";
export function done(d: Editor, s: Step) {
  return s.question ? answered(d, s.part, s.question.id) : uploads(s.part) && attached(d, s.part) > 0;
}
export function tally(d: Editor) {
  const items = steps(d.parts).filter(counted);
  return { done: items.filter((s) => done(d, s)).length, total: items.length };
}
const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;
export function partProgress(d: Editor, p: Part) {
  const n = attached(d, p);
  if (mode(p) === "files") {
    const pending = d.files.some((f) => f.partId === p.id && f.state === "pending");
    return n ? `${files(n)} attached` : pending ? "Upload pending" : "No files";
  }
  const qs = answerable(p),
    text = `${qs.filter((q) => !!d.answers[q.id]?.trim()).length} / ${qs.length} answered`;
  return n ? `${text} · ${files(n)}` : text;
}
/** Locate the current step of a part from its saved question ID, falling back to the part's first step. */
export function stepAt(all: Step[], part: Part, question?: string) {
  const own = all.filter((s) => s.part.id === part.id);
  return own.find((s) => s.question?.id === question) ?? own[0];
}
/** A Written Work part needs one accepted file or, in text mode, nonblank text; blank choices stay allowed. */
export function review(d: Editor) {
  const required = d.parts.filter(
    (p) => p.kind === "file_upload" && !attached(d, p) && (mode(p) === "files" || !answerable(p).some((q) => answered(d, p, q.id))),
  );
  const blank = steps(d.parts).filter((s) => counted(s) && !done(d, s));
  const missing = blank.flatMap((s) => (s.question ? [s.question] : []));
  return { required, missing, blank, pending: d.files.some((f) => f.state === "pending") };
}
