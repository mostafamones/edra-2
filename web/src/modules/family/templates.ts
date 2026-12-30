import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";

import type { MessageLanguage } from "./library";
import { score } from "./metrics";

export type MessageKind = "present" | "late" | "absence" | "absence_correction" | "recovery" | "result" | "result_correction";
export type MessageContent = {
  academy: string; student: string; title: string;
  date?: string; status?: string; lessons?: string[];
  /** First QR check-in (Present and Late only); Edra's wordings then name the arrival time. */
  checkedInAt?: string | null;
  /** Recovery notifications queued before the Lesson cutover. */
  units?: string[];
  type?: "exam" | "assignment"; score?: number; maxScore?: number; previousScore?: number | null;
};

const DATE: Record<MessageLanguage, Intl.DateTimeFormat> = {
  en: new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, weekday: "short", day: "numeric", month: "short", year: "numeric" }),
  ar: new Intl.DateTimeFormat("ar-EG-u-nu-latn", { timeZone: ACADEMY_TIME_ZONE, weekday: "long", day: "numeric", month: "long", year: "numeric" }),
};
const TIME: Record<MessageLanguage, Intl.DateTimeFormat> = {
  en: new Intl.DateTimeFormat("en-US", { timeZone: ACADEMY_TIME_ZONE, hour: "numeric", minute: "2-digit" }),
  ar: new Intl.DateTimeFormat("ar-EG-u-nu-latn", { timeZone: ACADEMY_TIME_ZONE, hour: "numeric", minute: "2-digit" }),
};
// Corrections message only Present or Late; Excused comes from the parent and never messages.
// Lowercase and gender-neutral: both read mid-sentence ("was present", "إلى حضور متأخر").
const STATUS: Record<MessageLanguage, Record<string, string>> = {
  en: { present: "present", late: "late" },
  ar: { present: "حضور", late: "حضور متأخر" },
};
const TYPE: Record<MessageLanguage, Record<string, string>> = {
  en: { exam: "exam", assignment: "assignment" },
  ar: { exam: "امتحان", assignment: "واجب" },
};
// WhatsApp template parameters cannot contain newlines, tabs or more than four consecutive spaces.
const clean = (value: string, max = 200) => value.replace(/[\n\r\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, max) || "-";

/**
 * Body parameters, in the order each template declares them:
 * present, late and absence {{1}} student {{2}} academy {{3}} session {{4}} its start time (WhatsApp dates the message);
 * absence_correction adds {{5}} the corrected status (Present or Late);
 * recovery {{1}} student {{2}} academy {{3}} missed session {{4}} its date {{5}} recovered lessons;
 * result {{1}} student {{2}} academy {{3}} Exam/Assignment {{4}} title {{5}} score;
 * result_correction adds {{6}} the corrected score, with {{5}} the previously announced score.
 */
export function templateParameters(kind: MessageKind, content: MessageContent, language: MessageLanguage = "en"): string[] {
  const base = [clean(content.student), clean(content.academy)];
  const date = content.date ? DATE[language].format(new Date(content.date)) : "-";
  const time = (value: string | null | undefined) => value ? TIME[language].format(new Date(value)).replace(/\s/g, " ") : "-";
  const marks = (value: number | null | undefined) => value === null || value === undefined ? "-" : `${score(value)}/${score(content.maxScore ?? 0)}`;
  const type = TYPE[language][content.type ?? ""] ?? "-";
  switch (kind) {
    case "present": case "late": case "absence": return [...base, clean(content.title), time(content.date)];
    case "absence_correction": return [...base, clean(content.title), date, STATUS[language][content.status ?? ""] ?? "-"];
    case "recovery": return [...base, clean(content.title), date, clean((content.lessons ?? content.units ?? []).join(language === "ar" ? "، " : ", "), 500)];
    case "result": return [...base, type, clean(content.title), marks(content.score)];
    case "result_correction": return [...base, type, clean(content.title), marks(content.previousScore), marks(content.score)];
  }
}

/**
 * Names of the positional parameters, in order. Edra's library templates use these named
 * parameters; an academy's own template takes the same values as {{1}}…{{n}}.
 */
export const PARAMETER_NAMES: Record<MessageKind, readonly string[]> = {
  present: ["student", "academy", "session", "time"],
  late: ["student", "academy", "session", "time"],
  absence: ["student", "academy", "session", "time"],
  absence_correction: ["student", "academy", "session", "date", "status"],
  recovery: ["student", "academy", "session", "date", "lessons"],
  result: ["student", "academy", "type", "title", "score"],
  result_correction: ["student", "academy", "type", "title", "previous_score", "score"],
};

/** Every value a body may use, by name and by position, plus `arrival_time` after a QR check-in. */
export function templateValues(kind: MessageKind, content: MessageContent, language: MessageLanguage = "en"): Record<string, string> {
  const list = templateParameters(kind, content, language);
  const values: Record<string, string> = {};
  PARAMETER_NAMES[kind].forEach((name, index) => { values[name] = list[index]; values[String(index + 1)] = list[index]; });
  if ((kind === "present" || kind === "late") && content.checkedInAt) {
    values.arrival_time = TIME[language].format(new Date(content.checkedInAt)).replace(/\s/g, " ");
  }
  return values;
}
