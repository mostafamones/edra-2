// Links a registered primary synthetic student from another academy of a multi-academy grant into the selected
// academy (shared-student.link). The student keeps one Auth account; the target academy gets its own profile and
// open-year annual record. A student already shared from the source academy is reported instead of linked again.
export const description = "Link a registered synthetic student from another granted academy into the selected academy";
export const writes = true;
export const params = {
  source: { description: "Source academy slug covered by the same grant", required: true },
  student: { description: "Source annual student record ID; defaults to the source academy's first unshared student" },
  level: { description: "Target level key; defaults to the selected academy's first level" },
  participation: { description: "Participation type", choices: ["in_person", "online_only"], default: "in_person" },
  group: { description: "Target primary group ID for in_person; defaults to the first group of the level without a track" },
  logical: { description: "Target logical ID (account:student:…); defaults to account:student:shared-<prefix>" },
};

export default async function run(ctx, params) {
  const target = ctx.context.academy.slug;
  if (params.source === target) throw new Error("source must be a different academy from the selected one");
  const sources = await ctx.call("students", {}, { academy: params.source });
  const student = params.student
    ? sources.find((entry) => entry.studentRecordId === params.student)
    : sources.find((entry) => !entry.shared);
  if (!student) throw new Error(params.student ? `Student ${params.student} is not registered in ${params.source}` : `No unshared student in ${params.source}`);

  const existing = (await ctx.call("students")).find(
    (entry) => entry.shared && entry.name === student.name && (entry.academies ?? []).includes(params.source),
  );
  if (existing) {
    ctx.log(`${student.name} is already shared into ${target} as ${existing.logicalId}.`);
    return { outcome: "existing", student: existing };
  }

  const level = params.level ?? ctx.context.levels[0];
  if (!ctx.context.levels.includes(level)) throw new Error(`Level ${level} is not offered by ${target}: ${ctx.context.levels.join(", ")}`);
  let primaryGroupId = null;
  if (params.participation === "in_person") {
    const { groups } = await ctx.call("groups");
    const group = params.group
      ? groups.find((entry) => entry.id === params.group)
      : groups.find((entry) => entry.levelId === level && entry.trackId === null);
    if (!group) throw new Error(params.group ? `Group ${params.group} is not an active group of ${target}` : `No ${level} group without a track in ${target}; pass --param group=<id>`);
    if (group.levelId !== level) throw new Error(`Group ${group.id} belongs to ${group.levelId}, not ${level}`);
    primaryGroupId = group.id;
  }

  const result = await ctx.call("shared-student.link", {
    key: ctx.key("shared-student"), sourceAcademy: params.source, sourceStudentRecordId: student.studentRecordId,
    ...(params.logical ? { logicalId: params.logical } : {}),
    levelId: level, trackId: null, participationType: params.participation, primaryGroupId, enrolledAt: null,
  });
  ctx.log(ctx.apply ? `Linked ${student.name} from ${params.source} into ${target}.` : "Preview only.");
  return result;
}
