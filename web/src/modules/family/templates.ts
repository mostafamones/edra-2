import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";

import { score } from "./metrics";

export type MessageKind = "absence" | "absence_correction" | "recovery" | "result" | "result_correction";
export type MessageContent = {
  academy: string; student: string; title: string;
  date?: string; status?: string; lessons?: string[];
  /** Recovery notifications queued before the Lesson cutover. */
  units?: string[];
  type?: "exam" | "assignment"; score?: number; maxScore?: number; previousScore?: number | null;
};

const DATE = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, weekday: "short", day: "numeric", month: "short", year: "numeric" });
const STATUS: Record<string, string> = { present: "Present", late: "Late", excused: "Excused", absent: "Absent", unknown: "Not recorded" };
const TYPE: Record<string, string> = { exam: "Exam", assignment: "Assignment" };
// WhatsApp template parameters cannot contain newlines, tabs or more than four consecutive spaces.
const clean = (value: string, max = 200) => value.replace(/[\n\r\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, max) || "-";

/**
 * Body parameters, in the order each approved template declares them:
 * absence {{1}} student {{2}} academy {{3}} session {{4}} date;
 * absence_correction adds {{5}} the corrected status;
 * recovery {{1}} student {{2}} academy {{3}} missed session {{4}} its date {{5}} recovered lessons;
 * result {{1}} student {{2}} academy {{3}} Exam/Assignment {{4}} title {{5}} score;
 * result_correction adds {{6}} the corrected score, with {{5}} the previously announced score.
 */
export function templateParameters(kind: MessageKind, content: MessageContent): string[] {
  const base = [clean(content.student), clean(content.academy)];
  const date = content.date ? DATE.format(new Date(content.date)) : "-";
  const marks = (value: number | null | undefined) => value === null || value === undefined ? "-" : `${score(value)}/${score(content.maxScore ?? 0)}`;
  switch (kind) {
    case "absence": return [...base, clean(content.title), date];
    case "absence_correction": return [...base, clean(content.title), date, STATUS[content.status ?? "unknown"] ?? "-"];
    case "recovery": return [...base, clean(content.title), date, clean((content.lessons ?? content.units ?? []).join(", "), 500)];
    case "result": return [...base, TYPE[content.type ?? ""] ?? "-", clean(content.title), marks(content.score)];
    case "result_correction": return [...base, TYPE[content.type ?? ""] ?? "-", clean(content.title), marks(content.previousScore), marks(content.score)];
  }
}
