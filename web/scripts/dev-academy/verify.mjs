// Read-only `inspect` and `verify` for a registered run. Baseline mode expects the exact initial
// scenario; integrity mode accepts legitimate later edits (new work, corrections) and checks only
// references, official history, isolation and effect suppression.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { uuid } from "./registry.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const MODES = new Set(["baseline", "integrity"]);
// Counts of schema that only some projects have (null where it is absent).
export const OPTIONAL_COUNTS = new Set(["content_finishes"]);

/** Exact initial counts implied by a scenario. */
export function expectedCounts(scenario) {
  const received = (r) => r.receivedAt !== null;
  const announced = (r) => r.state === "announced" || r.state === "late_announced";
  const items = scenario.attendancePublications.flatMap((p) => p.items);
  const parts = scenario.assignments.flatMap((a) => a.parts);
  const questions = scenario.exams.flatMap((e) => e.questions);
  const total = (list) => list.reduce((n, x) => n + x.maxScore, 0);
  const accounts = scenario.students.length + scenario.staff.filter((s) => !s.placeholder).length;
  return {
    accounts, accounts_loaded: accounts, auth_users: accounts, years: 1, open_years: 1,
    memberships: scenario.staff.length, groups: scenario.groups.length, schedules: scenario.schedules.length,
    schedule_slots: scenario.schedules.reduce((n, s) => n + s.slots.length, 0),
    student_records: scenario.students.length, linked_records: scenario.students.length,
    sessions_ended: scenario.sessions.length, sessions_live: 0, roster_entries: scenario.roster.length,
    attendance_sheets: scenario.attendancePublications.length, attendance_publications: scenario.attendancePublications.length,
    attendance_publication_items: items.length, attendance_records: items.length,
    attendance_effects: items.filter((i) => ["present", "late", "absent"].includes(i.status)).length,
    assignments: scenario.assignments.length, assignments_closed: scenario.assignments.filter((a) => a.kind === "historical").length,
    assignment_parts: parts.length,
    assignment_questions: parts.reduce((n, p) => n + (p.questions?.length ?? 1), 0),
    assignment_choices: parts.reduce((n, p) => n + (p.questions ?? []).reduce((m, q) => m + (q.choices?.length ?? 0), 0), 0),
    assignment_answers: scenario.assignmentResults.reduce((n, r) => n + (r.answers?.length ?? 0), 0),
    assignment_derived_marks: scenario.assignmentResults.reduce((n, r) => n + (r.components ?? []).filter((c) => c.fromAnswers).length, 0),
    assignment_max_total: total(parts),
    assignment_recipients: scenario.assignmentResults.length,
    assignment_marks: scenario.assignmentResults.reduce((n, r) => n + (r.components?.length ?? 0), 0),
    assignment_publications: scenario.assignmentResults.filter(announced).length,
    exams: scenario.exams.length,
    exam_parts: scenario.exams.reduce((n, e) => n + (e.parts?.length ?? 1), 0),
    exam_questions: questions.length,
    exam_choices: questions.reduce((n, q) => n + (q.choices?.length ?? 0), 0),
    exam_max_total: total(questions),
    exam_closures: scenario.exams.filter((e) => e.kind === "historical").length,
    exam_work: scenario.examResults.filter(received).length, exam_submissions: scenario.examResults.filter(received).length,
    exam_attempts: scenario.examResults.filter((r) => r.attempt).length,
    exam_online_answers: scenario.examResults.reduce((n, r) => n + (r.answers?.length ?? 0), 0),
    exam_submission_answers: scenario.examResults.reduce((n, r) => n + (r.answers?.length ?? 0), 0),
    exam_marks: scenario.examResults.reduce((n, r) => {
      const exam = scenario.exams.find((e) => e.id === r.examId);
      return n + (r.components ?? []).filter((c) => !exam.questions.find((q) => q.id === c.partId)?.choices).length;
    }, 0),
    exam_publications: scenario.examResults.filter((r) => r.state === "announced").length,
    ...(scenario.library && {
      content_lessons: scenario.library.units.length, content_placeholder_videos: scenario.library.assets.length,
      content_attachments: scenario.library.units.filter((u) => u.assignmentId).length,
      content_revisions: scenario.library.units.filter((u) => ["published", "published_edited"].includes(u.state)).length,
      content_grants: scenario.library.grants.length, content_revocations: scenario.library.grants.filter((g) => g.revokedAt).length,
      content_video_progress: scenario.library.progress.length,
    }),
    ...(scenario.sessionContent && {
      content_attachments: scenario.library.units.reduce((n, u) => n + u.items.filter((i) => i.kind === "assessment").length, 0),
      content_sections: scenario.library.sections.length,
      roster_unexpected: scenario.roster.filter((r) => r.origin === "unexpected").length,
      taught_sessions: scenario.sessionContent.length,
      taught_items: scenario.sessionContent.reduce((n, c) => n + c.lessonIds.length, 0),
      replacements: scenario.replacements.length, counted_replacements: scenario.replacements.length,
      attendance_grants: scenario.library.grants.filter((g) => g.kind === "attendance").length,
      attendance_outcomes: scenario.library.outcomes.length,
      content_progress_sessions: scenario.library.opens.length,
      content_finishes: scenario.library.finishes.length,
    }),
  };
}

export async function verificationReport(runSql, runId) {
  const sql = `begin read only;
select set_config('edra.dev_run', '${uuid(runId)}', true);
${readFileSync(join(HERE, "sql/verify.sql"), "utf8")}
rollback;`;
  const rows = await runSql(sql);
  return rows[0]?.result;
}

/** Returns {ok, problems, report}; never writes. */
export async function verifyRun(ctx, mode) {
  if (!MODES.has(mode)) throw new Error("--mode must be baseline or integrity.");
  const report = await verificationReport(ctx.runSql, ctx.runId);
  if (!report) return { ok: false, problems: ["run is not registered"], report: null };
  const problems = [...report.failures];
  const counts = report.counts;
  if (counts.effects !== counts.effects_suppressed) problems.push("effect suppression count differs from effects");
  if (report.projections?.staff?.past_sessions !== Math.min(counts.sessions_ended, 100)) problems.push("past sessions projection is incomplete");
  if (!report.projections?.student?.my_exams?.items?.length) problems.push("student exam projection is empty");
  if (mode === "baseline") {
    problems.push(...report.baseline_failures);
    for (const [name, value] of Object.entries(expectedCounts(ctx.scenario))) {
      if (OPTIONAL_COUNTS.has(name) && counts[name] === null) continue;
      if (counts[name] !== value) problems.push(`${name}: expected ${value}, found ${counts[name]}`);
    }
  }
  return { ok: problems.length === 0, problems, report };
}
