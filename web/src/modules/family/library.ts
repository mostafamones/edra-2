import type { MessageKind } from "./templates";

/**
 * Edra's parent-update template library. Each option is one Meta template name with an Arabic and an
 * English version; the academy picks one option per update type and one language. Edra's sender
 * sends the option as an approved template with named parameters (`{{student}}`, see
 * `PARAMETER_NAMES`); an academy account with Direct Send sends the same wording as plain utility
 * text. Meta rules: no parameter at the start or end, none adjacent. Arabic wording avoids verbs and
 * pronouns that depend on the student's gender.
 *
 * Present, Late and Absent name the session's start time (`{{time}}`), not its date: WhatsApp
 * already dates every message. Present and Late also have an `arrived` version naming the arrival
 * time instead (`{{arrival_time}}`), sent when the student checked in by QR; manual marking records
 * no arrival time.
 */
export type MessageLanguage = "ar" | "en";
export type LibraryWording = { name: string; ar: string; en: string };
export type LibraryOption = LibraryWording & { option: number; arrived?: LibraryWording };

export const MESSAGE_KINDS = ["present", "late", "absence", "absence_correction", "recovery", "result", "result_correction"] as const satisfies readonly MessageKind[];

export const KIND_LABELS: Record<MessageKind, string> = {
  present: "Present", late: "Late", absence: "Absent", absence_correction: "Absence correction",
  recovery: "Recovery", result: "Result", result_correction: "Score correction",
};

/**
 * Update types whose wordings come as a matched set: choosing option n for a set applies option n to
 * every kind in it, so Present, Late and Absent messages read alike.
 */
export type TemplateSet = { id: "attendance" | "results" | "recovery"; label: string; kinds: readonly MessageKind[] };
export const TEMPLATE_SETS: readonly TemplateSet[] = [
  { id: "attendance", label: "Attendance", kinds: ["present", "late", "absence", "absence_correction"] },
  { id: "results", label: "Results", kinds: ["result", "result_correction"] },
  { id: "recovery", label: "Recovery", kinds: ["recovery"] },
];

/** Body parameter count per kind; an own template must declare exactly these. */
export const PARAMETER_COUNT: Record<MessageKind, number> = { present: 4, late: 4, absence: 4, absence_correction: 5, recovery: 5, result: 5, result_correction: 6 };

type Entry = [ar: string, en: string] | [ar: string, en: string, arrivedAr: string, arrivedEn: string];
const options = (kind: MessageKind, entries: Entry[]): LibraryOption[] =>
  entries.map(([ar, en, arrivedAr, arrivedEn], index) => ({
    option: index + 1, name: `edra_${kind}_${index + 1}`, ar, en,
    ...(arrivedAr && arrivedEn ? { arrived: { name: `edra_${kind}_${index + 1}_arrived`, ar: arrivedAr, en: arrivedEn } } : {}),
  }));

// Option order is the tone order in WORDING_NAMES: Standard, Formal, Friendly, Brief.
export const TEMPLATE_LIBRARY: Record<MessageKind, LibraryOption[]> = {
  present: options("present", [
    ["متابعة الحضور من {{academy}}: تم تسجيل حضور {{student}} في حصة {{session}} الساعة {{time}} في الموعد.",
      "Attendance from {{academy}}: {{student}} attended {{session}} at {{time}} and arrived on time.",
      "متابعة الحضور من {{academy}}: تم تسجيل وصول {{student}} إلى حصة {{session}} الساعة {{arrival_time}} في الموعد.",
      "Attendance from {{academy}}: {{student}} checked in to {{session}} at {{arrival_time}}, arriving on time."],
    ["ولي الأمر الكريم، تحية طيبة من {{academy}}. نفيدكم بحضور {{student}} حصة {{session}} الساعة {{time}}. مع خالص التقدير.",
      "Dear parent, greetings from {{academy}}. We confirm that {{student}} attended {{session}} at {{time}}. Kind regards.",
      "ولي الأمر الكريم، تحية طيبة من {{academy}}. نفيدكم بحضور {{student}} حصة {{session}}، حيث تم تسجيل الوصول في تمام الساعة {{arrival_time}}. مع خالص التقدير.",
      "Dear parent, greetings from {{academy}}. We confirm that {{student}} attended {{session}}, arriving at {{arrival_time}}. Kind regards."],
    ["أهلاً من {{academy}}! سعدنا بحضور {{student}} حصة {{session}} الساعة {{time}}. نراكم في الحصة القادمة!",
      "Hi from {{academy}}! {{student}} joined {{session}} at {{time}}. See you next session!",
      "أهلاً من {{academy}}! سعدنا بحضور {{student}} حصة {{session}}، وكان تسجيل الوصول الساعة {{arrival_time}}. نراكم في الحصة القادمة!",
      "Hi from {{academy}}! {{student}} checked in to {{session}} at {{arrival_time}}. See you next session!"],
    ["من {{academy}}: تم تسجيل حضور {{student}} حصة {{session}} الساعة {{time}}. شكراً.",
      "From {{academy}}: {{student}} was present at {{session}} ({{time}}). Thanks.",
      "من {{academy}}: تم تسجيل وصول {{student}} إلى حصة {{session}} الساعة {{arrival_time}}. شكراً.",
      "From {{academy}}: {{student}} checked in to {{session}} at {{arrival_time}}. Thanks."],
  ]),
  late: options("late", [
    ["متابعة الحضور من {{academy}}: تم تسجيل تأخر {{student}} عن حصة {{session}} التي بدأت الساعة {{time}}. للاستفسار يرجى التواصل مع الأكاديمية.",
      "Attendance from {{academy}}: {{student}} arrived late to {{session}}, which started at {{time}}. Please contact the academy with any questions.",
      "متابعة الحضور من {{academy}}: تم تسجيل تأخر {{student}} عن حصة {{session}}، وتسجيل الوصول الساعة {{arrival_time}}. للاستفسار يرجى التواصل مع الأكاديمية.",
      "Attendance from {{academy}}: {{student}} arrived late to {{session}}, checking in at {{arrival_time}}. Please contact the academy with any questions."],
    ["ولي الأمر الكريم، تحية طيبة من {{academy}}. نفيدكم بتأخر {{student}} عن حصة {{session}} التي بدأت الساعة {{time}}، ونرجو الحرص على الحضور في الموعد. مع خالص التقدير.",
      "Dear parent, greetings from {{academy}}. We would like to inform you that {{student}} arrived late to {{session}}, which started at {{time}}. We kindly ask for punctual attendance. Kind regards.",
      "ولي الأمر الكريم، تحية طيبة من {{academy}}. نفيدكم بتأخر {{student}} عن حصة {{session}}، حيث تم تسجيل الوصول الساعة {{arrival_time}}. نرجو الحرص على الحضور في الموعد. مع خالص التقدير.",
      "Dear parent, greetings from {{academy}}. We would like to inform you that {{student}} arrived late to {{session}}, checking in at {{arrival_time}}. We kindly ask for punctual attendance. Kind regards."],
    ["أهلاً من {{academy}}! لاحظنا تأخر {{student}} قليلاً عن حصة {{session}} التي بدأت الساعة {{time}}. نتطلع لبداية في الموعد في الحصة القادمة.",
      "Hi from {{academy}}! {{student}} got to {{session}} a little late (it started at {{time}}). Hoping for an on-time start next session.",
      "أهلاً من {{academy}}! لاحظنا تأخر {{student}} قليلاً عن حصة {{session}}، وكان تسجيل الوصول الساعة {{arrival_time}}. نتطلع لبداية في الموعد في الحصة القادمة.",
      "Hi from {{academy}}! {{student}} got to {{session}} a little late, checking in at {{arrival_time}}. Hoping for an on-time start next session."],
    ["من {{academy}}: تم تسجيل تأخر {{student}} عن حصة {{session}} ({{time}}). شكراً.",
      "From {{academy}}: {{student}} was late to {{session}} ({{time}}). Thanks.",
      "من {{academy}}: تم تسجيل تأخر {{student}} عن حصة {{session}}، والوصول الساعة {{arrival_time}}. شكراً.",
      "From {{academy}}: {{student}} was late to {{session}}, checked in at {{arrival_time}}. Thanks."],
  ]),
  absence: options("absence", [
    ["متابعة الحضور من {{academy}}: تم تسجيل غياب {{student}} عن حصة {{session}} الساعة {{time}}. يرجى التواصل مع الأكاديمية إذا كان الغياب غير متوقع.",
      "Attendance from {{academy}}: {{student}} was absent from {{session}} at {{time}}. Please contact the academy if this is unexpected."],
    ["ولي الأمر الكريم، تحية طيبة من {{academy}}. نفيدكم بغياب {{student}} عن حصة {{session}} الساعة {{time}}. نرجو التواصل معنا في حال وجود أي استفسار. مع خالص التقدير.",
      "Dear parent, greetings from {{academy}}. We would like to inform you that {{student}} did not attend {{session}} at {{time}}. Please contact us with any questions. Kind regards."],
    ["أهلاً من {{academy}}! افتقدنا {{student}} في حصة {{session}} الساعة {{time}}. نتمنى أن يكون كل شيء على ما يرام.",
      "Hi from {{academy}}! We missed {{student}} at {{session}} ({{time}}). Hope all is well."],
    ["من {{academy}}: تم تسجيل غياب {{student}} عن حصة {{session}} ({{time}}). شكراً.",
      "From {{academy}}: {{student}} was absent from {{session}} ({{time}}). Thanks."],
  ]),
  absence_correction: options("absence_correction", [
    ["تصحيح من {{academy}}: تم تعديل تسجيل {{student}} في حصة {{session}} يوم {{date}} إلى {{status}} بدلاً من الغياب. يرجى تجاهل رسالة الغياب السابقة.",
      "Attendance correction from {{academy}}: {{student}} was {{status}} at {{session}} on {{date}}, not absent. Please disregard the earlier absence message."],
    ["ولي الأمر الكريم، تحية طيبة من {{academy}}. نعتذر عن رسالة الغياب السابقة، فقد تم تصحيح تسجيل {{student}} في حصة {{session}} يوم {{date}} إلى {{status}}. مع خالص التقدير.",
      "Dear parent, greetings from {{academy}}. Please accept our apologies: {{student}} was recorded as {{status}} at {{session}} on {{date}}, and the earlier absence notice was sent in error. Kind regards."],
    ["أهلاً من {{academy}}! تصحيح سريع: تسجيل {{student}} في حصة {{session}} يوم {{date}} هو {{status}} وليس غياباً. نعتذر عن الرسالة السابقة.",
      "Hi from {{academy}}! Quick fix: {{student}} was actually {{status}} at {{session}} on {{date}}. Please ignore our earlier absence message, sorry about that."],
    ["من {{academy}}: تصحيح، تسجيل {{student}} في حصة {{session}} يوم {{date}} هو {{status}} وليس غياباً. شكراً.",
      "From {{academy}}: correction, {{student}} was {{status}} at {{session}} on {{date}}, not absent. Thanks."],
  ]),
  recovery: options("recovery", [
    ["متابعة التعويض من {{academy}}: تم تعويض حصة {{session}} بتاريخ {{date}} لـ {{student}}، وشمل التعويض {{lessons}} في حصة تعويضية.",
      "Make-up from {{academy}}: {{student}} has made up {{session}} from {{date}}, covering {{lessons}} in a make-up session."],
    ["ولي الأمر الكريم، تحية طيبة من {{academy}}. نفيدكم بحضور {{student}} حصة تعويضية عن حصة {{session}} بتاريخ {{date}}، وشملت: {{lessons}}. مع خالص التقدير.",
      "Dear parent, greetings from {{academy}}. We confirm that {{student}} has made up {{session}} from {{date}}, covering {{lessons}}. Kind regards."],
    ["أهلاً من {{academy}}! تم تعويض ما فات {{student}} من حصة {{session}} بتاريخ {{date}}، وشمل: {{lessons}}. أحسنتم!",
      "Hi from {{academy}}! {{student}} made up {{session}} from {{date}} and covered {{lessons}}. Nice work!"],
    ["من {{academy}}: تم تعويض حصة {{session}} بتاريخ {{date}} لـ {{student}}، وشمل: {{lessons}}. شكراً.",
      "From {{academy}}: {{student}} made up {{session}} from {{date}}, covering {{lessons}}. Thanks."],
  ]),
  result: options("result", [
    ["نتيجة جديدة من {{academy}}: درجة {{student}} في {{title}} ({{type}}) هي {{score}}. للاستفسار يرجى التواصل مع الأكاديمية.",
      "Result from {{academy}}: {{student}} scored {{score}} on {{title}} ({{type}}). Please contact the academy with any questions."],
    ["ولي الأمر الكريم، تحية طيبة من {{academy}}. نفيدكم بأن درجة {{student}} في {{title}} ({{type}}) هي {{score}}. نرجو التواصل معنا في حال وجود أي استفسار. مع خالص التقدير.",
      "Dear parent, greetings from {{academy}}. {{student}} received {{score}} on {{title}} ({{type}}). Please contact us with any questions. Kind regards."],
    ["أهلاً من {{academy}}! نتيجة {{student}} في {{title}} ({{type}}) وصلت: {{score}}. لأي استفسار تواصلوا معنا.",
      "Hi from {{academy}}! {{student}}'s {{type}} result for {{title}} is in: {{score}}. Questions? Just contact us."],
    ["من {{academy}}: درجة {{student}} في {{title}} ({{type}}): {{score}}. شكراً.",
      "From {{academy}}: {{student}} scored {{score}} on {{title}} ({{type}}). Thanks."],
  ]),
  result_correction: options("result_correction", [
    ["تصحيح درجة من {{academy}}: الدرجة الصحيحة لـ {{student}} في {{title}} ({{type}}) هي {{score}} بدلاً من {{previous_score}}. يرجى تجاهل الدرجة السابقة.",
      "Score correction from {{academy}}: {{student}}'s score on {{title}} ({{type}}) is {{score}}, not {{previous_score}}. Please disregard the earlier score."],
    ["ولي الأمر الكريم، تحية طيبة من {{academy}}. نعتذر عن الدرجة المرسلة سابقاً، فالدرجة الصحيحة لـ {{student}} في {{title}} ({{type}}) هي {{score}} بدلاً من {{previous_score}}. مع خالص التقدير.",
      "Dear parent, greetings from {{academy}}. Please accept our apologies: the correct score for {{student}} on {{title}} ({{type}}) is {{score}}, not {{previous_score}} as previously sent. Kind regards."],
    ["أهلاً من {{academy}}! تصحيح سريع: درجة {{student}} في {{title}} ({{type}}) هي {{score}} وليست {{previous_score}}. نعتذر عن الخطأ.",
      "Hi from {{academy}}! Quick fix: {{student}}'s score on {{title}} ({{type}}) is {{score}}, not {{previous_score}}. Sorry for the mix-up."],
    ["من {{academy}}: تصحيح، درجة {{student}} في {{title}} ({{type}}) هي {{score}} وليست {{previous_score}}. شكراً.",
      "From {{academy}}: correction, {{student}} scored {{score}} on {{title}} ({{type}}), not {{previous_score}}. Thanks."],
  ]),
};

/** Each wording's tone, the same across update types so a set reads alike. */
export const WORDING_NAMES = ["Standard", "Formal", "Friendly", "Brief"] as const;
export const wordingName = (option: number) => WORDING_NAMES[option - 1] ?? `Wording ${option}`;

/** The chosen option, falling back to the first when a stored option no longer exists. */
export function libraryOption(kind: MessageKind, option: number | null | undefined): LibraryOption {
  const list = TEMPLATE_LIBRARY[kind];
  return list.find(entry => entry.option === option) ?? list[0];
}

/** The wording to send: the arrival version when there is an arrival time and the option has one. */
export function wordingFor(option: LibraryOption, values: Record<string, string>): LibraryWording {
  return values.arrival_time && option.arrived ? option.arrived : option;
}

/** Every Meta template name in the library, arrival versions included. */
export const LIBRARY_NAMES = new Set(Object.values(TEMPLATE_LIBRARY).flat().flatMap(entry => [entry.name, ...(entry.arrived ? [entry.arrived.name] : [])]));

/** Placeholder tokens: `{{student}}` (named) or `{{1}}` (positional). */
export const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;

/** The placeholder names or numbers in a body, in order of first use. */
export const placeholders = (body: string) => [...new Set([...body.matchAll(PLACEHOLDER)].map(match => match[1]))];

/** Fills placeholders by name or position; used for Direct Send text and option previews. */
export function renderBody(body: string, values: Record<string, string>): string {
  return body.replace(PLACEHOLDER, (match, key: string) => values[key] ?? match);
}
