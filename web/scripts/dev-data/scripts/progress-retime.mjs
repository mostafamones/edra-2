export const description = "Move one synthetic student's existing lesson activity and access dates together";
export const writes = true;
export const params = {
  student: { description: "Registered student record ID", required: true },
  lesson: { description: "Existing lesson ID", required: true },
  startsAt: { description: "Replacement access start in ISO 8601 with offset", required: true },
};

export default async function run(ctx, { student, lesson, startsAt }) {
  const studentRecordId = student;
  const result = await ctx.call("progress-retime.set", {
    studentRecordId, lessonId: lesson, startsAt, key: ctx.key("progress-retime"),
  });
  if (!ctx.apply) return result;

  const activity = await ctx.call("progress.activity", { studentRecordId });
  const actual = activity.lessons.find(({ id }) => id === lesson);
  const at = (value) => value === null ? null : Date.parse(value);
  if (!actual || at(actual.viewing.firstOpenedAt) !== at(result.openedAt)
    || at(actual.viewing.finishedAt) !== at(result.finishedAt)
    || at(actual.access.expiresAt) !== at(result.expiresAt)) {
    throw new Error(`Staff activity does not match the updated timeline for lesson ${lesson}`);
  }
  return { ...result, verified: true };
}
