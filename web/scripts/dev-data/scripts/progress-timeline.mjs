export const description = "Override one synthetic student's timeline on four existing lessons";
export const writes = true;
export const params = {
  student: { description: "Registered student record ID", required: true },
  twoDays: { description: "Existing lesson to complete in two days", required: true },
  fiveDays: { description: "Existing lesson to complete in five days", required: true },
  expired: { description: "Existing lesson to open without watching and let expire", required: true },
  extension: { description: "Existing lesson to complete after a 48-hour self-serve extension", required: true },
};

export default async function run(ctx, { student, twoDays, fiveDays, expired, extension }) {
  const lessonIds = [twoDays, fiveDays, expired, extension];
  const comparison = ctx.apply
    ? (await ctx.call("students")).find(({ studentRecordId }) => studentRecordId !== student)
    : null;
  const before = comparison ? await ctx.call("progress.activity", { studentRecordId: comparison.studentRecordId }) : null;
  const result = await ctx.call("progress-timeline.apply", {
    studentRecordId: student, lessonIds, key: ctx.key("progress-timeline"),
  });
  if (!ctx.apply) return result;

  const activity = await ctx.call("progress.activity", { studentRecordId: student });
  const lessons = result.lessons.map((expected) => {
    const actual = activity.lessons.find(({ id }) => id === expected.id);
    const at = (value) => value === null ? null : Date.parse(value);
    if (!actual || at(actual.viewing.firstOpenedAt) !== at(expected.openedAt)
      || at(actual.viewing.finishedAt) !== at(expected.finishedAt)
      || (expected.id === expired && (actual.access.status !== "expired"
        || !actual.expiries.some(value => at(value) === at(expected.expiresAt))))
      || (expected.id === extension && !actual.extensions.some(value => at(value) === at(expected.extendedAt)))) {
      throw new Error(`Staff activity does not match the scenario for lesson ${expected.id}`);
    }
    return { ...expected, viewing: actual.viewing.status, access: actual.access.status };
  });
  if (comparison) {
    const after = await ctx.call("progress.activity", { studentRecordId: comparison.studentRecordId });
    if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error("Another student's timeline changed");
  }
  return { ...result, lessons, verified: true, comparedStudent: comparison?.studentRecordId ?? null };
}
