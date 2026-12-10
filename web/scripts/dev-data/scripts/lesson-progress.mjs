// Creates or adjusts one registered synthetic student's progress for one published lesson: unopened, partial or
// completed. Video activity uses the scoped progress operation (saved coverage and playback sessions); attached
// assignments follow through the assignments domain (work received for completed, cleared back to expected for the
// other states when it has no marks). Another registered student's progress is read before and after to prove it is
// unaffected.
export const description = "Set one student's progress for one lesson (unopened, partial, completed) and verify it";
export const writes = true;
export const params = {
  student: { description: "Student record ID (see: call students)", required: true },
  lesson: { description: "Published lesson ID (see: call lessons)", required: true },
  state: { description: "unopened, partial or completed", required: true, choices: ["unopened", "partial", "completed"] },
  compare: { description: "Another registered student record ID to prove unaffected; defaults to another student of the run" },
};

const summary = (read) => ({
  completed: read.lesson.progress.completed, total: read.lesson.progress.total,
  items: read.lesson.progress.items.map(({ itemId, opened, completed, watchedSeconds }) => ({ itemId, opened: opened ?? null, completed, watchedSeconds: watchedSeconds ?? null })),
});

export default async function run(ctx, { student, lesson, state, compare }) {
  const other = compare ?? (await ctx.call("students")).map((s) => s.studentRecordId).find((id) => id !== student);
  const otherBefore = other ? await ctx.call("progress", { studentRecordId: other, lessonId: lesson }).catch((error) => ({ unavailable: error.message })) : null;
  const before = await ctx.call("progress", { studentRecordId: student, lessonId: lesson });

  const set = await ctx.call("progress.set", { studentRecordId: student, lessonId: lesson, state, key: ctx.key(`progress:${state}`) });
  const assessments = [];
  for (const item of set.assessments ?? []) {
    if (item.kind !== "assignment") { assessments.push({ ...item, outcome: "not handled" }); continue; }
    const row = await ctx.call("marks", { assignmentId: item.assessment_id, studentRecordId: student }).catch((error) => ({ error: error.message }));
    if (row.error) { assessments.push({ ...item, outcome: row.error }); continue; }
    const received = ["submitted", "late"].includes(row.workStatus);
    const want = state === "completed" ? !received : received && row.markedParts === 0;
    if (received && state !== "completed" && row.markedParts > 0) { assessments.push({ ...item, outcome: "kept: marked work" }); continue; }
    if (!want) { assessments.push({ ...item, outcome: "unchanged", workStatus: row.workStatus }); continue; }
    const saved = await ctx.call("assignment.work", {
      assignmentId: item.assessment_id, studentRecordId: student, expectedVersion: row.version,
      status: state === "completed" ? "submitted" : "expected", receivedAt: state === "completed" ? new Date().toISOString() : null,
    });
    assessments.push({ ...item, outcome: saved.planned ? "planned" : saved.outcome });
  }

  const after = await ctx.call("progress", { studentRecordId: student, lessonId: lesson });
  const otherAfter = other ? await ctx.call("progress", { studentRecordId: other, lessonId: lesson }).catch((error) => ({ unavailable: error.message })) : null;
  const otherUnchanged = other ? JSON.stringify(otherBefore) === JSON.stringify(otherAfter) : null;
  if (ctx.apply && otherUnchanged === false) throw new Error(`Progress of ${other} changed`);
  return {
    student, lesson, state, outcome: set.outcome, replayed: set.replayed ?? false, assessments,
    before: summary(before), after: summary(after), comparedStudent: other ?? null, otherUnchanged,
  };
}
