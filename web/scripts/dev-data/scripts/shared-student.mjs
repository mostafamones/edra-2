// Links one registered primary synthetic student from a source academy into the selected target academy (both covered
// by the developer's multi-academy CLI grant) or enriches the already-linked shared student in place with lesson
// progress, assignment work and an academic note. All writes stay scoped to synthetic records and keep external
// deliveries suppressed.
export const description = "Link a registered synthetic student across two granted academies and enrich their target activity";
export const writes = true;
export const params = {
  source: { description: "Source academy slug covered by the grant", required: true },
  student: { description: "Source student record ID (defaults to the most active single-academy in-person student in source)" },
  logicalId: { description: "Logical ID in the target run (default: account:student:shared-01)", default: "account:student:shared-01" },
  level: { description: "Target level ID (default: preparatory-3)", default: "preparatory-3" },
  mode: { description: "Target participation type (in_person or online_only)", choices: ["in_person", "online_only"], default: "in_person" },
  group: { description: "Target primary group ID (defaults to the first active group of the target level for in_person)" },
  enrich: { description: "Enrich target lesson progress and academic note (yes or no)", choices: ["yes", "no"], default: "yes" },
};

export default async function run(ctx, { source, student, logicalId, level, mode, group, enrich }) {
  const targetSlug = ctx.context.academy.slug;
  const granted = ctx.context.academies ?? [];
  const sourceAcademy = granted.find((item) => item.slug === source || item.id === source || item.runId === source);
  if (!sourceAcademy) throw new Error(`Source academy "${source}" is not covered by the current CLI grant.`);
  if (sourceAcademy.slug === targetSlug) throw new Error("Source and target academies must be different.");

  const [sourceStudents, targetStudents, groupData] = await Promise.all([
    ctx.call("students", {}, { academy: sourceAcademy.slug }),
    ctx.call("students"),
    ctx.call("groups"),
  ]);

  const existing = targetStudents.find((entry) => entry.logicalId === logicalId) ?? null;
  let linkResult = null;
  let targetRecordId = existing?.studentRecordId ?? null;
  let sourceStudent = null;

  if (existing) {
    sourceStudent = sourceStudents.find((entry) => entry.studentRecordId === student)
      ?? sourceStudents.find((entry) => entry.shared && entry.name === existing.name)
      ?? null;
  } else {
    sourceStudent = student
      ? sourceStudents.find((entry) => entry.studentRecordId === student)
      : (sourceStudents.find((entry) => !entry.shared && entry.participationType === "in_person") ?? sourceStudents[0]);
    if (!sourceStudent) throw new Error(`No eligible source student found in ${sourceAcademy.slug}.`);

    const levelTracks = (groupData.tracks ?? []).filter((track) => track.levelId === level);
    let primaryGroupId = null;
    let trackId = levelTracks.length === 1 ? levelTracks[0].id : null;
    if (mode === "in_person") {
      const picked = group
        ? (groupData.groups ?? []).find((item) => item.id === group)
        : (groupData.groups ?? []).find((item) => item.levelId === level);
      if (!picked) throw new Error(`No active group found for level "${level}" in ${targetSlug}.`);
      primaryGroupId = picked.id;
      trackId = picked.trackId ?? null;
    }

    linkResult = await ctx.call("shared-student.link", {
      sourceAcademy: sourceAcademy.slug,
      sourceStudentRecordId: sourceStudent.studentRecordId,
      logicalId,
      levelId: level,
      trackId,
      participationType: mode,
      primaryGroupId,
      key: ctx.key("link"),
    });
    targetRecordId = linkResult.studentRecordId ?? null;
  }

  const enrichment = { lessons: [], note: null, otherUnchanged: null };
  const compare = targetStudents.find((entry) => entry.studentRecordId !== targetRecordId)?.studentRecordId ?? null;

  if (enrich === "yes" && targetRecordId && (ctx.apply || existing)) {
    const lessons = (await ctx.call("lessons", { limit: 50 }))
      .filter((item) => item.state === "published" && item.levelId === level);
    const targets = [
      ...(lessons[0] ? [{ lessonId: lessons[0].id, state: "completed" }] : []),
      ...(lessons[1] ? [{ lessonId: lessons[1].id, state: "partial" }] : []),
    ];
    const otherBefore = compare && targets[0]
      ? await ctx.call("progress", { studentRecordId: compare, lessonId: targets[0].lessonId }).catch(() => null)
      : null;

    for (const item of targets) {
      const res = await ctx.call("progress.set", {
        studentRecordId: targetRecordId,
        lessonId: item.lessonId,
        state: item.state,
        key: ctx.key(`progress:${item.lessonId}:${item.state}`),
      }).catch((error) => ({ skipped: error.message }));
      enrichment.lessons.push({ ...item, outcome: res.outcome ?? (res.planned ? "planned" : res.skipped ?? "ok") });
    }

    const noteRes = await ctx.call("note.create", {
      key: ctx.key("note:welcome"),
      studentRecordId: targetRecordId,
      body: `Multi-academy synthetic testing check-in (${sourceAcademy.slug} + ${targetSlug}).`,
      student: true,
      parent: true,
    }).catch((error) => ({ skipped: error.message }));
    enrichment.note = noteRes.noteId ? { noteId: noteRes.noteId, outcome: "saved" } : noteRes;

    if (compare && targets[0] && otherBefore) {
      const otherAfter = await ctx.call("progress", { studentRecordId: compare, lessonId: targets[0].lessonId }).catch(() => null);
      enrichment.otherUnchanged = JSON.stringify(otherBefore) === JSON.stringify(otherAfter);
      if (ctx.apply && enrichment.otherUnchanged === false) throw new Error(`Progress of unrelated student ${compare} changed.`);
    }
  } else if (enrich === "yes") {
    enrichment.note = { planned: true, note: "Enrichment runs after linking with --apply." };
  }

  const [sourceAfter, targetAfter] = ctx.apply
    ? await Promise.all([
      ctx.call("students", {}, { academy: sourceAcademy.slug }),
      ctx.call("students"),
    ])
    : [sourceStudents, targetStudents];

  const targetEntry = targetAfter.find((entry) => entry.logicalId === logicalId) ?? null;
  const sourceEntry = sourceStudent
    ? (sourceAfter.find((entry) => entry.studentRecordId === sourceStudent.studentRecordId) ?? null)
    : null;

  return {
    sourceAcademy: sourceAcademy.slug,
    targetAcademy: targetSlug,
    alreadyLinked: Boolean(existing),
    logicalId,
    link: linkResult,
    sourceStudent: sourceEntry,
    targetStudent: targetEntry,
    enrichment,
  };
}
