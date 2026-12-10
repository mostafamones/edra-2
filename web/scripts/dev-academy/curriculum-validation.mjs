// edra-dev-v8 invariants: curriculum tree, taught sessions, replacement attendance, access and learning activity.
import { cairoToUtcMs } from "./time.mjs";

const DAY = 86_400_000;
const PUBLISHED = new Set(["published", "published_edited"]);
const ms = (value) => Date.parse(value);

export function validateCurriculum(scenario) {
  const errors = [];
  const fail = (message) => errors.push(message);
  const lib = scenario.library;
  if (!lib?.sections || !scenario.sessionContent || !scenario.replacements) return ["missing curriculum"];
  const refMs = cairoToUtcMs(scenario.config.referenceDate, "00:00");
  const placement = new Map(scenario.placements.map((p) => [p.studentId, p]));
  const sessions = new Map(scenario.sessions.map((s) => [s.id, s]));
  const schedules = new Map(scenario.schedules.map((s) => [s.id, s]));
  const groupLevel = new Map(scenario.groups.map((g) => [g.id, g.levelKey]));
  const levelOf = (session) => session.levelKey ?? groupLevel.get(session.groupId);
  const units = new Map(lib.units.map((u) => [u.id, u]));
  const assets = new Map(lib.assets.map((a) => [a.id, a]));
  const sections = new Map(lib.sections.map((s) => [s.id, s]));
  const assignments = new Map(scenario.assignments.map((a) => [a.id, a]));
  const exams = new Map(scenario.exams.map((e) => [e.id, e]));

  const online = new Set(scenario.placements.filter((p) => p.mode === "online-only").map((p) => p.studentId));
  if (online.size !== 60) fail(`expected 60 online-only students, got ${online.size}`);
  if (scenario.roster.some((r) => online.has(r.studentId))) fail("online-only students must have no attendance");
  const level = scenario.assignments.filter((a) => a.audience === "level").length;
  const group = scenario.assignments.length - level;
  if (!(level >= 2 * group && group > 0)) fail(`assignments must be mostly level-wide with a few group ones (${level} level, ${group} group)`);
  for (const r of scenario.assignmentResults) {
    if (assignments.get(r.assignmentId).audience !== "level" && online.has(r.studentId)) fail(`${r.key} gives group work to an online-only student`);
  }

  // Curriculum tree: every lesson in its level's section (or the root), positions dense per parent.
  const siblings = new Map();
  for (const s of lib.sections) siblings.set(`${s.levelKey}:root`, [...(siblings.get(`${s.levelKey}:root`) ?? []), s.position]);
  for (const u of lib.units) {
    const section = u.sectionId ? sections.get(u.sectionId) : null;
    if (u.sectionId && section?.levelKey !== u.levelKey) fail(`${u.key} is placed in another level's section`);
    const parent = `${u.levelKey}:${u.sectionId ?? "root"}`;
    siblings.set(parent, [...(siblings.get(parent) ?? []), u.position]);
    const videos = u.items.filter((i) => i.kind === "explanation");
    if (!videos.length || videos.some((i) => !assets.get(i.assetId)?.durationSeconds)) fail(`${u.key} needs explanation videos of known duration`);
    if (PUBLISHED.has(u.state) !== (u.publishedAt !== null)) fail(`${u.key} publication does not match its state`);
    if (u.publishedAt && (ms(u.publishedAt) < ms(scenario.config.academicYear.startsAt) || ms(u.publishedAt) >= refMs)) fail(`${u.key} is published outside the history`);
    for (const item of u.items.filter((i) => i.kind === "assessment")) {
      const target = item.assessmentKind === "assignment" ? assignments.get(item.assessmentId) : exams.get(item.assessmentId);
      if (!target || target.audience !== "level" || target.levelKey !== u.levelKey) fail(`${u.key} attaches an incompatible assessment`);
      else if (u.publishedAt && ms(target.assignedAt ?? scenario.config.academicYear.startsAt) > ms(u.publishedAt)) fail(`${u.key} is published before its assignment exists`);
    }
    if (u.optionalReview !== (u.type === "revision")) fail(`${u.key} review flag does not match its type`);
  }
  for (const [parent, positions] of siblings) {
    const sorted = [...positions].sort((a, b) => a - b);
    if (sorted.some((p, i) => p !== i)) fail(`curriculum positions under ${parent} are not dense`);
  }
  const attached = lib.units.flatMap((u) => u.items.filter((i) => i.kind === "assessment").map((i) => i.assessmentId));
  if (new Set(attached).size !== attached.length) fail("an assessment is attached twice");

  // Taught content: published lessons of the session's level, saved during the session.
  const taught = new Map();
  for (const c of scenario.sessionContent) {
    const session = sessions.get(c.sessionId);
    if (!session) { fail(`taught content references an unknown session ${c.sessionId}`); continue; }
    if (taught.has(c.sessionId)) fail(`${session.key} has two taught lists`);
    taught.set(c.sessionId, new Set(c.lessonIds));
    if (ms(c.savedAt) < ms(session.startsAt) || ms(c.savedAt) > ms(session.endsAt)) fail(`${session.key} taught list is saved outside the session`);
    for (const id of c.lessonIds) {
      const u = units.get(id);
      if (!u || !PUBLISHED.has(u.state) || ms(u.publishedAt) >= ms(c.savedAt) || u.levelKey !== levelOf(session)) fail(`${session.key} teaches an unavailable lesson`);
    }
  }
  if (scenario.sessions.some((s) => !taught.has(s.id))) fail("every session records its taught lesson");

  // Replacement attendance.
  const items = new Map();
  const published = new Map(scenario.attendancePublications.map((p) => [p.sessionId, p.publishedAt]));
  for (const p of scenario.attendancePublications) for (const i of p.items) items.set(`${p.sessionId}:${i.studentId}`, i.status);
  const origin = new Map(scenario.roster.map((r) => [`${r.sessionId}:${r.studentId}`, r.origin]));
  const seen = new Set();
  for (const r of scenario.replacements) {
    const original = sessions.get(r.originalSessionId);
    const replacement = sessions.get(r.replacementSessionId);
    const pair = `${r.studentId}:${r.originalSessionId}`;
    if (seen.has(pair)) fail(`${r.key} duplicates a recovery`);
    seen.add(pair);
    if (!original || !replacement || original.id === replacement.id) { fail(`${r.key} references invalid sessions`); continue; }
    if (!schedules.get(original.scheduleId).mandatory || origin.get(`${original.id}:${r.studentId}`) !== "expected" || items.get(`${original.id}:${r.studentId}`) !== "absent") fail(`${r.key} original is not a finalized expected mandatory absence`);
    if (!["present", "late"].includes(items.get(`${replacement.id}:${r.studentId}`))) fail(`${r.key} replacement attendance is not Present or Late`);
    if (ms(replacement.startsAt) < ms(original.endsAt)) fail(`${r.key} replacement precedes the missed session`);
    if (!r.lessonIds.length || r.lessonIds.some((id) => !taught.get(original.id)?.has(id) || !taught.get(replacement.id)?.has(id))) fail(`${r.key} covers a lesson not taught in both sessions`);
    if (ms(r.recordedAt) < Math.max(ms(published.get(original.id)), ms(published.get(replacement.id))) || ms(r.recordedAt) >= refMs) fail(`${r.key} is recorded before both sheets are final`);
  }

  // Access windows and learning activity.
  const grants = new Map(lib.grants.map((g) => [g.id, g]));
  const grantsOf = new Map();
  for (const g of lib.grants) {
    const u = units.get(g.unitId);
    const p = placement.get(g.studentId);
    grantsOf.set(`${g.studentId}:${g.unitId}`, [...(grantsOf.get(`${g.studentId}:${g.unitId}`) ?? []), g]);
    if (!u || !PUBLISHED.has(u.state) || p.levelKey !== u.levelKey) fail(`${g.key} targets an unavailable lesson`);
    else if (ms(g.startsAt) < ms(u.publishedAt)) fail(`${g.key} starts before the lesson is published`);
    if (ms(g.startsAt) < ms(p.enrolledAt) || ms(g.expiresAt) <= ms(g.startsAt) || ms(g.issuedAt) >= refMs) fail(`${g.key} has an invalid window`);
    if (g.previousGrantId && (grants.get(g.previousGrantId)?.studentId !== g.studentId || grants.get(g.previousGrantId)?.unitId !== g.unitId)) fail(`${g.key} chains to another lesson's grant`);
    if (g.revokedAt && (ms(g.revokedAt) <= ms(g.startsAt) || ms(g.revokedAt) >= ms(g.expiresAt))) fail(`${g.key} is revoked outside its window`);
    if (g.kind === "attendance" && online.has(g.studentId)) fail(`${g.key} gives attendance access to an online-only student`);
  }
  const active = (studentId, unitId, atMs) => (grantsOf.get(`${studentId}:${unitId}`) ?? []).some((g) => ms(g.startsAt) <= atMs
    && atMs < Math.min(ms(g.expiresAt), g.revokedAt ? ms(g.revokedAt) : Infinity));
  const firstOpen = new Map();
  for (const o of lib.opens) {
    if (!active(o.studentId, o.unitId, ms(o.createdAt))) fail(`playback of ${units.get(o.unitId)?.key} by ${o.studentId} has no active access`);
    if (ms(o.createdAt) < ms(placement.get(o.studentId).enrolledAt) || ms(o.createdAt) >= refMs) fail(`playback of ${o.unitId} is outside enrollment or the history`);
    const k = `${o.studentId}:${o.unitId}`;
    if (!firstOpen.has(k) || o.createdAt < firstOpen.get(k)) firstOpen.set(k, o.createdAt);
  }
  const coverage = new Map();
  for (const r of lib.progress) {
    const a = assets.get(r.assetId);
    if (r.ranges.some(([lo, hi]) => !(lo >= 0 && hi > lo && hi <= a.durationSeconds))) fail(`progress for ${r.assetId} is outside the video`);
    if (!active(r.studentId, r.unitId, ms(r.updatedAt) - 1)) fail(`progress for ${units.get(r.unitId)?.key} by ${r.studentId} was saved without access`);
    if (ms(r.updatedAt) >= refMs) fail("progress is saved after the reference date");
    coverage.set(`${r.studentId}:${r.unitId}:${r.assetId}`, r.ranges.reduce((n, [lo, hi]) => n + hi - lo, 0));
  }
  for (const f of lib.finishes) {
    const u = units.get(f.unitId);
    const k = `${f.studentId}:${f.unitId}`;
    const done = u.items.filter((i) => i.kind === "explanation").every((i) => (coverage.get(`${k}:${i.assetId}`) ?? 0) >= assets.get(i.assetId).durationSeconds * 0.9);
    if (!done) fail(`finish of ${u.key} lacks 90% coverage of every video`);
    if (!firstOpen.has(k) || f.finishedAt <= firstOpen.get(k) || ms(f.finishedAt) >= refMs) fail(`finish of ${u.key} is not after its first open`);
  }
  const finished = new Set(lib.finishes.map((f) => `${f.studentId}:${f.unitId}`));
  for (const [k] of coverage) {
    const [studentId, unitId] = k.split(":");
    const u = units.get(unitId);
    const done = u.items.filter((i) => i.kind === "explanation").every((i) => (coverage.get(`${studentId}:${unitId}:${i.assetId}`) ?? 0) >= assets.get(i.assetId).durationSeconds * 0.9);
    if (done && !finished.has(`${studentId}:${unitId}`)) fail(`${u.key} reached 90% for ${studentId} without a recorded finish`);
  }
  // Attendance outcomes match finalized Present/Late items at sessions that taught the lesson.
  for (const o of lib.outcomes) {
    if (!["present", "late"].includes(items.get(`${o.sessionId}:${o.studentId}`)) || !taught.get(o.sessionId)?.has(o.unitId)) fail(`attendance access for ${o.unitId} has no qualifying attendance`);
    if (!grants.has(o.grantId) || ms(o.expiresAt) - ms(o.startsAt) < units.get(o.unitId).accessDays * DAY) fail(`attendance access for ${o.unitId} has an invalid grant`);
  }
  if ((scenario.examples ?? []).length !== 3) fail("expected three named progress examples");
  return errors;
}
