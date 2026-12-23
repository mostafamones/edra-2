/** Pure helpers shared by the developer data CLI commands (no server-only imports, so they are unit tested directly). */

export type CliResult = { ok: true; data: unknown } | { ok: false; error: string; [detail: string]: unknown };

type Row = { marks: { partId: string; fromAnswers: boolean }[]; answers: { partId: string }[] };

/**
 * Parts whose saved question-level entries a part mark would replace: the part has saved answers, or its current
 * mark is derived from answers. A fast or excused part mark replaces that part's answer entries in the domain.
 */
export function replacedParts(row: Row, marks: { partId: string }[]): string[] {
  const withAnswers = new Set([...row.answers.map((answer) => answer.partId), ...row.marks.filter((mark) => mark.fromAnswers).map((mark) => mark.partId)]);
  return [...new Set(marks.map((mark) => mark.partId))].filter((partId) => withAnswers.has(partId));
}

const STATUS: Record<string, number> = {
  invalid_request: 400, unsupported_command: 400, validation: 400, invalid_marks: 400, invalid_received_at: 400, invalid_level: 400,
  invalid_track: 400, invalid_group: 400, invalid_enrolled_at: 400, same_academy: 400,
  invalid_assessment: 400, invalid_score: 400, unknown_part: 400, question_excluded: 400,
  unauthorized: 401, forbidden: 403, academy_unavailable: 403, academy_required: 400, not_found: 404, apply_required: 428,
  conflict: 409, busy: 409, idempotency_conflict: 409, existing_work: 409, existing_student: 409, replaces_answers: 409, assignment_conflict: 409, stale_basis: 409,
  throttled: 429, unavailable: 503,
};
/** HTTP status for a command result; other domain refusals are 422. */
export const statusOf = (result: CliResult) => (result.ok ? 200 : STATUS[result.error] ?? 422);
