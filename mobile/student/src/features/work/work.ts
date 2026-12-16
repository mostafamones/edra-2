import type { Call, Editor, Part, Question, WorkPage, WorkService } from "../../api/work.ts";
export type WorkTarget = { academyId: string } & ({ assignmentId: string } | { examId: string });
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
export const dateLabel = (date: string) =>
  new Date(date).toLocaleString("en-GB", { timeZone: zone, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
const day = (date: number) =>
  new Date(date).toLocaleDateString("en-GB", { timeZone: zone, weekday: "long", day: "numeric", month: "short", year: "numeric" });
/** The one date shown for an exam. Submitted exams show no start window. */
export function examDate(e: Pick<WorkPage["exams"][number], "action" | "opensAt" | "closesAt">) {
  const opening = e.action === "not_yet_open",
    date = e.action === "submitted" ? null : opening ? e.opensAt : e.closesAt;
  return { date, label: date ? `${opening ? "Opens" : "Last start"} ${dateLabel(date)}` : "" };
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
export function workRows(academy: { id: string; name: string }, page: Omit<WorkPage, "hasMore">, now: number) {
  const group = (date: string | null, overdue: boolean) =>
    !date ? "No date" : overdue ? "Overdue" : day(Date.parse(date)) === day(now) ? "Today" : day(Date.parse(date));
  return [
    ...page.assignments.map((a) => {
      const date = a.receipt?.submittedAt ?? a.result?.publishedAt ?? a.dueAt,
        submitted = !!(a.receipt || a.result),
        late = !!a.dueAt && Date.parse(a.dueAt) < now && !submitted && a.canEdit;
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
        group: group(date, late),
        academy: academy.name,
        info: [status, date && `${submitted ? "" : "Due "}${dateLabel(date)}`].filter(Boolean).join(" · "),
      };
    }),
    ...page.exams.map((e) => {
      const submitted = e.action === "submitted",
        { date, label } = examDate(e);
      return {
        target: { academyId: academy.id, examId: e.id },
        type: "Exam",
        title: e.title,
        submitted,
        date,
        group: group(date, false),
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
        (!a.date ? Number(!!b.date) : !b.date ? -1 : (Date.parse(a.date) - Date.parse(b.date)) * (submitted ? -1 : 1)),
    );
}
export function mode(p: Part) {
  return p.kind === "file_upload" ? (p.mode ?? (p.responseMode === "typed" ? "text" : "files")) : null;
}
const complete = (d: Pick<Editor, "files">, p: Part) => d.files.filter((f) => f.partId === p.id && f.state === "complete").length;
export const answerable = (p: Part) => p.questions.filter((q) => !q.excluded);
export function answered(d: Editor, p: Part, id: string) {
  return mode(p) === "files" ? complete(d, p) > 0 : !!d.answers[id]?.trim();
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
  return s.question ? answered(d, s.part, s.question.id) : mode(s.part) === "files" && complete(d, s.part) > 0;
}
export function tally(d: Editor) {
  const items = steps(d.parts).filter(counted);
  return { done: items.filter((s) => done(d, s)).length, total: items.length };
}
export function partProgress(d: Editor, p: Part) {
  if (mode(p) === "files") {
    const n = complete(d, p),
      pending = d.files.some((f) => f.partId === p.id && f.state === "pending");
    return n ? `${n} ${n === 1 ? "file" : "files"} attached` : pending ? "Upload pending" : "No files";
  }
  const qs = answerable(p);
  return `${qs.filter((q) => answered(d, p, q.id)).length} / ${qs.length} answered`;
}
/** Locate the current step of a part from its saved question ID, falling back to the part's first step. */
export function stepAt(all: Step[], part: Part, question?: string) {
  const own = all.filter((s) => s.part.id === part.id);
  return own.find((s) => s.question?.id === question) ?? own[0];
}
export function review(d: Editor) {
  const required = d.parts.filter(
    (p) => p.kind === "file_upload" && (mode(p) === "files" ? !complete(d, p) : !answerable(p).some((q) => answered(d, p, q.id))),
  );
  const blank = steps(d.parts).filter((s) => counted(s) && !done(d, s));
  const missing = blank.flatMap((s) => (s.question ? [s.question] : []));
  return { required, missing, blank, pending: d.files.some((f) => f.state === "pending") };
}
