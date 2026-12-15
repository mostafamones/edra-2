import type { Assignment, StudentWork } from "./types";

/**
 * A narrowing of the student list to one part/question (lost/full/unmarked) or a score distribution bucket (e.g. 90–100%).
 */
export type PartQuestionFocus = { kind: "part" | "question"; id: string; outcome: "lost" | "unmarked" | "full" };
export type RangeFocus = { kind: "range"; min: number; max: number };
export type MarkFocus = PartQuestionFocus | RangeFocus;

export type FocusTarget = { label: string; title: string; max: number };

export const rangeLabel = (focus: RangeFocus) => `${focus.min}–${focus.max}%`;

/** Matches the exact same 10-percentage-point bucketing used by ScoreDistribution. */
export function matchesScoreRange(total: string | null, maxScore: number, complete: boolean, focus: RangeFocus): boolean {
  if (!complete || total === null || maxScore <= 0) return false;
  const pct = (Number(total) / maxScore) * 100;
  const bucket = Math.min(Math.max(0, Math.floor(pct / 10)), 9);
  return bucket * 10 === focus.min;
}

/** The focused part or question: its short label ("1.3", "P2"), full title, and maximum. */
export function focusTarget(assignment: Assignment, focus: Pick<PartQuestionFocus, "kind" | "id">): FocusTarget | null {
  for (const part of assignment.parts) {
    if (focus.kind === "part" && part.id === focus.id) {
      return { label: `P${part.position}`, title: `Part ${part.position} · ${part.title}`, max: Number(part.maxScore) };
    }
    const question = focus.kind === "question" ? part.questions.find((entry) => entry.id === focus.id) : undefined;
    if (question && !question.excluded) {
      return { label: `${part.position}.${question.position}`, title: `Question ${part.position}.${question.position} · ${part.title}`, max: Number(question.maxScore) };
    }
  }
  return null;
}

/** The student's score on the focused part (fast marks included) or question, or null while it has none. */
export function focusScore(student: StudentWork, focus: Pick<PartQuestionFocus, "kind" | "id">): number | null {
  if (focus.kind === "question") {
    const answer = student.answers.find((entry) => entry.questionId === focus.id);
    return answer ? Number(answer.score) : null;
  }
  const mark = student.marks.find((entry) => entry.partId === focus.id && entry.kind === "mark");
  return mark ? Number(mark.score) : null;
}

/** Unmarked means no question-level score; scored outcomes compare that score with the maximum. */
export function matchesFocus(student: StudentWork, focus: PartQuestionFocus, max: number): boolean {
  const score = focusScore(student, focus);
  if (focus.outcome === "unmarked") return score === null;
  if (score === null) return false;
  return focus.outcome === "lost" ? score < max : score >= max;
}
