import type { AnsweringApi } from "../src/modules/exams/student/answering/controller";
import { studentFailure } from "../src/modules/exams/student/errors";
import type { StudentExamAnswer, StudentExamAnswering, StudentExamAnswerPatch, StudentExamAttemptState, StudentExamBrief, StudentExamEditor, StudentExamTerminal } from "../src/modules/exams/student/types";

/**
 * Student exam answering fixture: replaces the transport the answering controller calls. One in-memory attempt;
 * `state=loading` never answers, `state=error` refuses the attempt, and `state=offline` fails the first save once.
 */
const state = new URLSearchParams(location.search).get("state");
const serverNow = "2026-10-28T12:00:00Z";
const at = (minutes: number) => new Date(Date.parse(serverNow) + minutes * 60_000).toISOString();
export const attempt: StudentExamAttemptState = {
  id: "preview-attempt", startedAt: at(-5), deadlineAt: at(40), cutoffAt: at(40), departureCount: 0, finalizedAt: null, finalizationReason: null, superseded: false, answersVersion: 1,
};
export const editor: StudentExamEditor = { token: "preview-token", generation: 1, expiresAt: at(1.5), heartbeatSeconds: 30, leaseSeconds: 90 };

const choices = (question: number, labels: string[]) => labels.map((label, index) => ({ id: `q${question}-${index}`, label }));
// Question 3 is excluded: the map and headings keep the authored numbers 1, 2, 4 and 5.
const parts: StudentExamAnswering["parts"] = [
  { id: "part-a", kind: "question_sheet", title: "Part A · Multiple choice", instructions: "Choose one answer for each question.", questions: [
    { id: "q1", number: 1, kind: "question_sheet", partId: "part-a", excluded: false, prompt: "What is 3/4 written as a decimal?", choices: choices(1, ["0.34", "0.75", "1.33", "7.5"]) },
    { id: "q2", number: 2, kind: "question_sheet", partId: "part-a", excluded: false, prompt: "Which fraction is equal to 50%? · أي كسر يساوي ٥٠٪؟", choices: choices(2, ["1/5", "1/2", "2/3"]) },
    { id: "q3", number: 3, kind: "question_sheet", partId: "part-a", excluded: true, prompt: "Removed question", choices: choices(3, ["A", "B"]) },
    { id: "q4", number: 4, kind: "question_sheet", partId: "part-a", excluded: false, prompt: "Round 2.469 to one decimal place.", choices: choices(4, ["2.4", "2.5", "2.47"]) },
  ] },
  { id: "part-b", kind: "written_work", title: "Part B · Written work", instructions: "", questions: [
    { id: "q5", number: 5, kind: "written_work", partId: "part-b", excluded: false, prompt: "Explain how you compare 2/3 and 3/5 without a calculator.", choices: [] },
  ] },
];
let version = attempt.answersVersion;
const answers: Record<string, StudentExamAnswer> = { q1: { choiceId: "q1-1", text: null } };
let failSave = state === "offline";
/** Saved patches in order, for assertions. */
const saves: StudentExamAnswerPatch[][] = [];
(window as unknown as { examSaves: typeof saves }).examSaves = saves;

const brief = (): StudentExamBrief => ({ serverNow, attempt: { ...attempt, answersVersion: version }, excludedQuestionIds: ["q3"] });
const terminal = (): StudentExamTerminal => ({ accountId: "preview-student", serverNow, attempt: { ...attempt, answersVersion: version, finalizedAt: serverNow, finalizationReason: "submitted" }, submission: { source: "online", reason: "submitted", submittedAt: serverNow } });
const doc = (): StudentExamAnswering => ({
  accountId: "preview-student", serverNow, title: "Fractions and decimals · الكسور", instructions: "Answer every question. Calculators are not allowed.",
  attempt: { ...attempt, answersVersion: version }, editor: { generation: editor.generation, expiresAt: editor.expiresAt, heartbeatSeconds: editor.heartbeatSeconds, leaseSeconds: editor.leaseSeconds },
  parts, excludedQuestionIds: ["q3"], answers: structuredClone(answers), departures: [],
});
const never = () => new Promise<never>(() => {});

export function answeringApi(): AnsweringApi {
  return {
    read: async () => state === "loading" ? never() : state === "error" ? studentFailure("not_eligible") : { ok: true, kind: "state", state: doc() },
    heartbeat: async () => ({ ok: true, kind: "renewed", expiresAt: editor.expiresAt, state: brief() }),
    claim: async () => ({ ok: true, kind: "claimed", ...editor }),
    release: async () => ({ ok: true, kind: "released" }),
    save: async (_token, expectedVersion, patch) => {
      if (failSave) { failSave = false; return studentFailure("unavailable"); }
      if (expectedVersion !== version) return { ok: true, kind: "conflict", answersVersion: version, state: brief() };
      for (const item of patch) answers[item.questionId] = "choiceId" in item ? { choiceId: item.choiceId, text: null } : { choiceId: null, text: item.text };
      saves.push(patch);
      version += 1;
      return { ok: true, kind: "saved", answersVersion: version, replayed: false, state: brief() };
    },
    submit: async () => ({ ok: true, kind: "submitted", replayed: false, state: terminal() }),
    departure: async () => studentFailure("unavailable"),
  };
}
