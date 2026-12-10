// Named edra-dev-v8 students checked against the staff Progress (staff_student_progress) and Online activity
// (staff_student_activity) reads where those reads are installed. Read-only; the comparison itself is pure.
import { createHash } from "node:crypto";

import { uuid } from "./registry.mjs";

/** The database ID of a scenario ID in a run, as load.sql's pg_temp.rid computes it. */
export function runId(run, scenarioId) {
  const hex = createHash("md5").update(`${run}:${scenarioId}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const projectionsInstalledSql = `select (to_regprocedure('public.staff_student_activity(uuid,uuid)') is not null
  and to_regprocedure('public.staff_student_progress(uuid,uuid,integer,text)') is not null) as result;`;

/** Both reads for each example, as the generated Owner (pages of 24 Progress rows). Rolled back. */
export const projectionsSql = (run, accountKeys) => `begin read only;
${projectionsQuery(run, accountKeys)}
rollback;`;

/** The statements of projectionsSql: the Owner's claims (transaction-local), then one jsonb `result`. */
export function projectionsQuery(run, accountKeys) {
  const keys = accountKeys.map((k) => {
    if (!/^account:student:[a-z0-9-]+$/.test(k)) throw new Error("Unexpected example account key.");
    return `'${k}'`;
  }).join(", ");
  return `select set_config('request.jwt.claims', (select jsonb_build_object('sub', a.user_id)::text from edra_private.dev_accounts a
  where a.run_id = '${uuid(run)}' and a.logical_id = 'account:staff:owner'), true);
select coalesce(jsonb_agg(jsonb_build_object('accountKey', a.logical_id, 'recordId', a.annual_student_record_id,
    'activity', public.staff_student_activity(r.academy_id, a.annual_student_record_id),
    'progress', (select jsonb_agg(public.staff_student_progress(r.academy_id, a.annual_student_record_id, o, '') order by o)
      from generate_series(0, 240, 24) o)) order by a.logical_id), '[]'::jsonb) as result
from edra_private.dev_accounts a join edra_private.dev_runs r on r.id = a.run_id
where a.run_id = '${run}' and a.logical_id in (${keys});`;
}

/** Problems between the scenario's named examples and the projections read for them; [] when they agree. */
export function exampleProblems(scenario, run, rows) {
  const problems = [];
  const placement = new Map(scenario.placements.map((p) => [p.studentId, p]));
  const students = new Map(scenario.students.map((s) => [s.key, s]));
  for (const example of scenario.examples ?? []) {
    const row = rows.find((r) => r.accountKey === example.accountKey);
    const label = `${example.role} ${example.studentKey}`;
    if (!row) { problems.push(`${label}: no projection`); continue; }
    const student = students.get(example.studentKey);
    const lessons = new Map((row.progress ?? []).flatMap((page) => page.lessons ?? []).map((l) => [l.id, l]));
    const activity = new Map((row.activity?.lessons ?? []).map((l) => [l.id, l]));
    const regular = scenario.library.units.filter((u) => u.levelKey === placement.get(student.id).levelKey && !u.optionalReview
      && u.publishedAt && ["published", "published_edited"].includes(u.state));
    const finished = new Map(example.finishes.map((f) => [f.lessonKey, f.finishedAt]));
    for (const unit of regular) {
      const id = runId(run, unit.id);
      const progress = lessons.get(id);
      if (!progress) { problems.push(`${label}: Progress lacks ${unit.key}`); continue; }
      const expected = finished.has(unit.key) ? "watched" : null;
      const status = progress.viewing?.status;
      if (expected === "watched" ? status !== "watched" : status === "watched") problems.push(`${label}: ${unit.key} is ${status}, expected ${expected ?? "not watched"}`);
      const at = progress.viewing?.finishedAt;
      if (finished.has(unit.key) && (!at || Date.parse(at) !== Date.parse(finished.get(unit.key)))) problems.push(`${label}: ${unit.key} finished at ${at ?? "none"}, expected ${finished.get(unit.key)}`);
      if (finished.has(unit.key) && !activity.has(id)) problems.push(`${label}: Online activity lacks ${unit.key}`);
    }
    if (row.activity?.backlog?.total !== example.backlog) problems.push(`${label}: backlog ${row.activity?.backlog?.total}, expected ${example.backlog}`);
    for (const key of example.replacements) {
      const r = scenario.replacements.find((x) => x.key === key);
      const lesson = lessons.get(runId(run, r.lessonIds[0]));
      const replaced = lesson?.attendance?.find((a) => a.sessionId === runId(run, r.replacementSessionId));
      if (replaced?.replacementFor !== runId(run, r.originalSessionId)) problems.push(`${label}: Progress does not show replacement ${key}`);
    }
  }
  return problems;
}

/** Hosted check of the examples; {installed:false} where the reads are not deployed. */
export async function verifyExamples({ runSql, runId: run, scenario }) {
  if (!(scenario.examples ?? []).length) return { installed: false, problems: [] };
  const installed = (await runSql(projectionsInstalledSql))[0]?.result === true;
  if (!installed) return { installed, problems: [] };
  const rows = (await runSql(projectionsSql(run, scenario.examples.map((e) => e.accountKey)))).at(-1)?.result ?? [];
  return { installed, problems: exampleProblems(scenario, run, rows), rows };
}
