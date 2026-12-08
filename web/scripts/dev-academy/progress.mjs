// edra-dev-v8 learning activity, consistent with the official records:
// * Present/Late attendance at a session that taught a lesson grants explanation access exactly as the attendance
//   consumer does (start at the publication, the lesson's access days, a later unrevoked expiry is preserved).
// * In-person students revisit taught lessons (top performers most), and most absences that were neither attended
//   elsewhere nor replaced are caught up online through a staff grant the next day.
// * Online-only students work through the regular lessons in order: most a lesson or two behind publication, many a
//   few lessons behind, two far behind; late joiners catch up in clustered evening sittings.
// * Every watch happens inside an active grant, after enrollment and before the reference date. Opens are playback
//   sessions; a lesson finishes at the first moment every explanation video reached 90% unique coverage, and later
//   replays never move that time. Some backlog grants actually expire unwatched and one is revoked.
import { addDays, cairoDate, cairoToUtcMs, iso } from "./time.mjs";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const MINUTE = 60_000;
const REVISIT = { top: 0.6, strong: 0.4, middle: 0.22, struggling: 0.1 };
const round2 = (n) => Math.round(n * 100) / 100;

export function populateProgress(scenario, rand) {
  const lib = scenario.library;
  const refMs = cairoToUtcMs(scenario.config.referenceDate, "00:00");
  const lastMs = refMs - 90 * MINUTE;
  const units = new Map(lib.units.map((u) => [u.id, u]));
  const assets = new Map(lib.assets.map((a) => [a.id, a]));
  const placement = new Map(scenario.placements.map((p) => [p.studentId, p]));
  const sessions = new Map(scenario.sessions.map((s) => [s.id, s]));
  const taught = new Map(scenario.sessionContent.map((c) => [c.sessionId, c.lessonIds]));
  const instructor = scenario.staff.find((s) => s.role === "instructor" && !s.placeholder).id;
  const videosOf = (unit) => unit.items.filter((i) => i.kind === "explanation").map((i) => ({ item: i, asset: assets.get(i.assetId) }));
  const sectionLessons = new Map();
  for (const u of lib.units) if (u.sectionId) sectionLessons.set(u.sectionId, [...(sectionLessons.get(u.sectionId) ?? []), u].sort((a, b) => a.position - b.position));
  const orderedSections = new Set(lib.sections.filter((s) => s.requireOrder).map((s) => s.id));

  // Access ------------------------------------------------------------------------------------------------------
  const current = new Map(); // `${student}:${unit}` -> latest grant
  const addGrant = ({ key, studentId, unitId, kind, startsMs, expiresMs, issuedMs = startsMs, actorId }) => {
    const previous = current.get(`${studentId}:${unitId}`) ?? null;
    const grant = {
      id: rand.uuid(key), key, studentId, unitId, kind, actorId, issuedAt: iso(issuedMs), startsAt: iso(startsMs), expiresAt: iso(expiresMs),
      previousGrantId: previous?.id ?? null, previousExpiry: previous?.expiresAt ?? null, revokedAt: null,
    };
    lib.grants.push(grant);
    current.set(`${studentId}:${unitId}`, grant);
    return grant;
  };
  const endOf = (g) => Math.min(Date.parse(g.expiresAt), g.revokedAt ? Date.parse(g.revokedAt) : Infinity);
  const covers = (studentId, unitId, fromMs, toMs) => {
    const g = current.get(`${studentId}:${unitId}`);
    return g && Date.parse(g.startsAt) <= fromMs && toMs <= endOf(g);
  };

  // Attendance access, publication by publication, as the consumer records it.
  const publications = [...scenario.attendancePublications].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt) || a.key.localeCompare(b.key));
  const attendedAt = []; // {studentId, unitId, sessionId, publishedMs}
  for (const p of publications) {
    const lessons = taught.get(p.sessionId);
    if (!lessons) continue;
    for (const item of p.items) {
      if (!["present", "late"].includes(item.status)) continue;
      for (const unitId of lessons) {
        const unit = units.get(unitId);
        const startsMs = Date.parse(p.publishedAt);
        const expiresMs = startsMs + unit.accessDays * DAY;
        const previous = current.get(`${item.studentId}:${unitId}`);
        let grant = previous;
        let outcome = "preserved";
        if (!previous || Date.parse(previous.expiresAt) < expiresMs || previous.revokedAt) {
          grant = addGrant({ key: `grant:${item.key}:${unit.key}`, studentId: item.studentId, unitId, kind: "attendance", startsMs, expiresMs, actorId: sessions.get(p.sessionId).startedById });
          outcome = "granted";
        }
        lib.outcomes.push({ sessionId: p.sessionId, studentId: item.studentId, unitId, grantId: grant.id, outcome, startsAt: p.publishedAt, expiresAt: grant.expiresAt });
        attendedAt.push({ studentId: item.studentId, unitId, sessionId: p.sessionId, publishedMs: startsMs });
      }
    }
  }

  // Watching ----------------------------------------------------------------------------------------------------
  const progress = new Map(); // `${student}:${unit}:${asset}` -> row
  const finishes = new Map(); // `${student}:${unit}` -> ms
  const freeAt = new Map(); // student -> ms
  // The first evening sitting on or after fromMs, after the student's previous sitting.
  const sitting = (studentId, fromMs, key) => {
    let start = Math.max(fromMs, freeAt.get(studentId) ?? 0);
    const day = cairoDate(start);
    const evening = cairoToUtcMs(day, "18:30") + Math.floor(rand.unit(`${key}:minute`) * 150) * MINUTE;
    if (start < evening) start = evening;
    else if (start > cairoToUtcMs(day, "23:00")) start = cairoToUtcMs(addDays(day, 1), "18:30") + Math.floor(rand.unit(`${key}:minute`) * 150) * MINUTE;
    return start;
  };
  const finishedBefore = (studentId, unit, atMs) => (finishes.get(`${studentId}:${unit.id}`) ?? Infinity) < atMs;
  // Required order: an earlier lesson of an ordered section must be finished first.
  const orderAllows = (studentId, unit, atMs) => !orderedSections.has(unit.sectionId)
    || sectionLessons.get(unit.sectionId).filter((u) => u.position < unit.position && u.publishedAt).every((u) => finishedBefore(studentId, u, atMs));
  const expectedLength = (unit, mode) => videosOf(unit).reduce((n, v) => n + v.asset.durationSeconds, 0) * (mode === "finish" ? 1.05 : 0.8) * 1000 + 10 * MINUTE;

  // mode: finish (every video past 90%), partial (part of the first video), open (opened, barely watched), replay.
  function watch(studentId, unit, startMs, mode, key) {
    let t = startMs;
    let crossed = null;
    const videos = videosOf(unit);
    for (const [v, { item, asset }] of videos.entries()) {
      if (mode !== "finish" && mode !== "replay" && v > 0) break;
      const d = asset.durationSeconds;
      const k = `${key}:v${v + 1}`;
      const from = mode === "replay" ? round2(d * 0.2 * rand.unit(`${k}:from`)) : 0;
      const share = mode === "finish" ? 0.93 + 0.07 * rand.unit(`${k}:share`) : mode === "partial" ? 0.15 + 0.5 * rand.unit(`${k}:share`)
        : mode === "open" ? 0.01 + 0.04 * rand.unit(`${k}:share`) : 0.3 + 0.4 * rand.unit(`${k}:share`);
      const to = round2(Math.min(d, from + d * share));
      const id = `${studentId}:${unit.id}:${asset.id}`;
      const row = progress.get(id) ?? { studentId, unitId: unit.id, assetId: asset.id, ranges: [], positionSeconds: 0, updatedAt: null, sequence: 0, sessions: [] };
      const saves = Math.max(1, Math.ceil((to - from) / 10));
      const openKey = `open:${k}`;
      row.sessions.push({ id: rand.uuid(openKey), itemId: item.id, createdAt: iso(t), sequence: saves });
      row.ranges = mergeRanges([...row.ranges, [from, to]]);
      row.positionSeconds = to;
      const end = t + (to - from) * 1000 + Math.floor(rand.unit(`${k}:pause`) * 90) * 1000;
      row.updatedAt = iso(end);
      progress.set(id, row);
      if (mode === "finish") crossed = t + Math.min(to, d * 0.9 + 10 - from) * 1000;
      t = end + (30 + Math.floor(rand.unit(`${k}:gap`) * 120)) * 1000;
    }
    if (mode === "finish" && !finishes.has(`${studentId}:${unit.id}`)) finishes.set(`${studentId}:${unit.id}`, crossed);
    freeAt.set(studentId, t + 5 * MINUTE);
    return t;
  }
  // Watches when the sitting fits the student's current access and the required order; returns whether it did.
  function tryWatch(studentId, unit, fromMs, mode, key) {
    const start = sitting(studentId, fromMs, key);
    const end = start + expectedLength(unit, mode);
    if (end >= lastMs || !covers(studentId, unit.id, start, end) || !orderAllows(studentId, unit, start)) return false;
    watch(studentId, unit, start, mode, key);
    return true;
  }

  const students = [...scenario.students];
  const tierOf = (s) => s.profile.tier;

  // In-person: revisits of attended lessons, then online catch-up of uncovered absences.
  const revisited = new Set();
  for (const a of attendedAt) {
    const student = scenario.students.find((s) => s.id === a.studentId);
    const k = `revisit:${student.key}:${units.get(a.unitId).key}`;
    if (revisited.has(`${a.studentId}:${a.unitId}`) || rand.unit(k) >= REVISIT[tierOf(student)]) continue;
    revisited.add(`${a.studentId}:${a.unitId}`);
    const mode = rand.unit(`${k}:mode`) < (tierOf(student) === "top" ? 0.85 : 0.55) ? "finish" : rand.unit(`${k}:open`) < 0.3 ? "open" : "partial";
    tryWatch(a.studentId, units.get(a.unitId), a.publishedMs + (1 + Math.floor(rand.unit(`${k}:day`) * 6)) * DAY, mode, k);
  }
  const covered = new Set(attendedAt.map((a) => `${a.studentId}:${a.unitId}`));
  const catchUps = [];
  for (const p of publications) {
    const lessons = taught.get(p.sessionId);
    const session = sessions.get(p.sessionId);
    if (!lessons || !session.groupId) continue;
    for (const item of p.items) {
      if (item.status !== "absent") continue;
      for (const unitId of lessons) {
        const unit = units.get(unitId);
        const pair = `${item.studentId}:${unitId}`;
        if (covered.has(pair)) continue;
        covered.add(pair);
        const k = `catch-up:${item.key}`;
        if (rand.unit(k) >= 0.78) continue; // the rest stay in the backlog
        const startsMs = Date.parse(p.publishedAt) + 18 * HOUR;
        if (startsMs + 2 * DAY >= lastMs) continue;
        addGrant({ key: `grant:${k}`, studentId: item.studentId, unitId, kind: "staff", startsMs, expiresMs: startsMs + unit.accessDays * DAY, actorId: session.startedById });
        const mode = rand.unit(`${k}:mode`) < 0.8 ? "finish" : "partial";
        if (tryWatch(item.studentId, unit, startsMs + Math.floor(rand.unit(`${k}:day`) * 4) * DAY, mode, k)) catchUps.push({ studentId: item.studentId, unitId, sessionId: p.sessionId });
      }
    }
  }

  // Online-only: pace classes, then in-order watching with grants issued the morning of each first sitting.
  const online = students.filter((s) => placement.get(s.id).mode === "online-only")
    .sort((a, b) => rand.unit(`pace:${a.key}`) - rand.unit(`pace:${b.key}`));
  const pace = new Map(online.map((s, i) => [s.id, i < 2 ? "far" : i < 2 + Math.round(online.length * 0.35) ? "behind" : "on-pace"]));
  const regular = (levelKey) => lib.units.filter((u) => u.levelKey === levelKey && !u.optionalReview && u.publishedAt
    && ["published", "published_edited"].includes(u.state)).sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  let revoked = 0;
  for (const student of online) {
    const p = placement.get(student.id);
    const enrolledMs = Date.parse(p.enrolledAt);
    const lessons = regular(p.levelKey);
    const kind = pace.get(student.id);
    const delayDays = kind === "far" ? 32 : kind === "behind" ? 13 + Math.floor(rand.unit(`pace-days:${student.key}`) * 9) : 1 + Math.floor(rand.unit(`pace-days:${student.key}`) * 5);
    let stopped = false;
    for (const [i, unit] of lessons.entries()) {
      const k = `online:${student.key}:${unit.key}`;
      const publishedMs = Date.parse(unit.publishedAt);
      // Lessons published before enrollment are caught up in clustered sittings after joining.
      const fromMs = Math.max(publishedMs + delayDays * DAY + Math.floor(rand.unit(`${k}:jitter`) * 2) * DAY, enrolledMs + DAY);
      const start = sitting(student.id, fromMs, k);
      const finalLesson = i === lessons.length - 1 || start + 3 * DAY >= lastMs;
      if (stopped || start + expectedLength(unit, "finish") >= lastMs) {
        // Backlog: some lessons were granted when published and the access ran out unwatched; one is revoked.
        const grantMs = Math.max(publishedMs, enrolledMs) + 6 * HOUR;
        if (!current.has(`${student.id}:${unit.id}`) && grantMs + 2 * DAY < lastMs && rand.unit(`${k}:granted`) < (kind === "on-pace" ? 0.2 : 0.45)) {
          const g = addGrant({ key: `grant:${k}:backlog`, studentId: student.id, unitId: unit.id, kind: "staff", startsMs: grantMs, expiresMs: grantMs + unit.accessDays * DAY, actorId: instructor });
          if (kind === "behind" && revoked < 2 && grantMs + 3 * DAY < lastMs) {
            g.revokedAt = iso(grantMs + 2 * DAY);
            revoked++;
          }
        }
        stopped = true;
        continue;
      }
      const morning = cairoToUtcMs(cairoDate(start), "09:00");
      const previous = current.get(`${student.id}:${unit.id}`);
      if (!previous || endOf(previous) < start + expectedLength(unit, "finish")) {
        // A grant issued when the lesson came out, which lapsed before the student got to it.
        const earlyMs = Math.max(publishedMs, enrolledMs) + 6 * HOUR;
        if (!previous && kind === "behind" && morning - earlyMs > unit.accessDays * DAY + DAY && rand.unit(`${k}:lapsed`) < 0.4) {
          addGrant({ key: `grant:${k}:lapsed`, studentId: student.id, unitId: unit.id, kind: "staff", startsMs: earlyMs, expiresMs: earlyMs + unit.accessDays * DAY, actorId: instructor });
        }
        addGrant({ key: `grant:${k}`, studentId: student.id, unitId: unit.id, kind: "staff", startsMs: morning, expiresMs: morning + unit.accessDays * DAY, actorId: instructor });
      }
      const mode = finalLesson ? (rand.unit(`${k}:last`) < 0.3 ? "open" : rand.unit(`${k}:last`) < 0.75 ? "partial" : "finish") : "finish";
      if (!tryWatch(student.id, unit, fromMs, mode, k)) { stopped = true; continue; }
      if (mode !== "finish") stopped = true;
    }
    // Strong online students also look at optional revision lessons.
    if (["top", "strong"].includes(student.profile.tier)) {
      for (const unit of lib.units.filter((u) => u.levelKey === p.levelKey && u.optionalReview && u.publishedAt)) {
        const k = `online-revision:${student.key}:${unit.key}`;
        const fromMs = Math.max(Date.parse(unit.publishedAt), enrolledMs) + DAY;
        if (rand.unit(k) >= 0.5 || fromMs + 3 * DAY >= lastMs) continue;
        const morning = cairoToUtcMs(cairoDate(sitting(student.id, fromMs, k)), "09:00");
        if (!current.has(`${student.id}:${unit.id}`)) addGrant({ key: `grant:${k}`, studentId: student.id, unitId: unit.id, kind: "staff", startsMs: morning, expiresMs: morning + unit.accessDays * DAY, actorId: instructor });
        tryWatch(student.id, unit, fromMs, "finish", k);
      }
    }
  }

  // Replays of finished lessons while access lasts; the first finish time stays.
  for (const [pair, finishedMs] of [...finishes.entries()].sort()) {
    const [studentId, unitId] = pair.split(":");
    const student = scenario.students.find((s) => s.id === studentId);
    const k = `replay:${student.key}:${units.get(unitId).key}`;
    if (rand.unit(k) >= (tierOf(student) === "top" ? 0.35 : 0.12)) continue;
    tryWatch(studentId, units.get(unitId), finishedMs + (2 + Math.floor(rand.unit(`${k}:day`) * 5)) * DAY, "replay", k);
  }

  // Rows ----------------------------------------------------------------------------------------------------------
  for (const row of [...progress.values()].sort((a, b) => `${a.studentId}${a.unitId}${a.assetId}`.localeCompare(`${b.studentId}${b.unitId}${b.assetId}`))) {
    const latest = row.sessions.at(-1);
    lib.progress.push({ studentId: row.studentId, unitId: row.unitId, assetId: row.assetId, ranges: row.ranges, positionSeconds: row.positionSeconds, updatedAt: row.updatedAt, resumeSessionId: latest.id });
    for (const s of row.sessions) lib.opens.push({ id: s.id, studentId: row.studentId, unitId: row.unitId, assetId: row.assetId, itemId: s.itemId, sequence: s.sequence, createdAt: s.createdAt });
  }
  for (const [pair, ms] of [...finishes.entries()].sort()) {
    const [studentId, unitId] = pair.split(":");
    lib.finishes.push({ studentId, unitId, finishedAt: iso(ms) });
  }
  lib.grants.sort((a, b) => a.issuedAt.localeCompare(b.issuedAt) || a.key.localeCompare(b.key));
  scenario.examples = examples(scenario, { pace, catchUps, finishes, units });
}

function mergeRanges(ranges) {
  const sorted = ranges.map(([a, b]) => [a, b]).sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const r of sorted) {
    const last = out.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else out.push(r);
  }
  return out;
}

// Named students for hand testing and hosted verification of the staff Progress and Online activity reads.
function examples(scenario, { pace, catchUps, finishes, units }) {
  const lib = scenario.library;
  const placement = new Map(scenario.placements.map((p) => [p.studentId, p]));
  const finishedCount = (id) => lib.finishes.filter((f) => f.studentId === id).length;
  const describe = (student, role) => {
    const regular = lib.units.filter((u) => u.levelKey === placement.get(student.id).levelKey && !u.optionalReview && u.publishedAt && ["published", "published_edited"].includes(u.state));
    const viewing = Object.fromEntries(regular.map((u) => {
      const rows = lib.progress.filter((r) => r.studentId === student.id && r.unitId === u.id);
      const status = finishes.has(`${student.id}:${u.id}`) ? "watched" : rows.length ? "partial" : "none";
      return [u.key, status];
    }));
    return {
      role, studentKey: student.key, accountKey: student.accountKey, mode: placement.get(student.id).mode,
      watched: Object.values(viewing).filter((v) => v === "watched").length,
      partial: Object.values(viewing).filter((v) => v === "partial").length,
      backlog: Object.values(viewing).filter((v) => v !== "watched").length,
      finishes: lib.finishes.filter((f) => f.studentId === student.id).map((f) => ({ lessonKey: units.get(f.unitId).key, finishedAt: f.finishedAt }))
        .sort((a, b) => a.lessonKey.localeCompare(b.lessonKey)),
      replacements: scenario.replacements.filter((r) => r.studentId === student.id).map((r) => r.key),
    };
  };
  const online = scenario.students.filter((s) => placement.get(s.id).mode === "online-only");
  const yearStart = scenario.config.academicYear.startsAt;
  const steady = online.filter((s) => pace.get(s.id) === "on-pace" && placement.get(s.id).enrolledAt === yearStart).sort((a, b) => finishedCount(b.id) - finishedCount(a.id) || a.key.localeCompare(b.key))[0];
  const behind = online.filter((s) => pace.get(s.id) === "far").sort((a, b) => a.key.localeCompare(b.key))[0];
  const withReplacement = new Set(scenario.replacements.map((r) => r.studentId));
  const withCatchUp = new Set(catchUps.map((c) => c.studentId));
  const inPerson = scenario.students.filter((s) => withReplacement.has(s.id) && withCatchUp.has(s.id))
    .sort((a, b) => (a.profile.tier === "top" ? 0 : 1) - (b.profile.tier === "top" ? 0 : 1) || finishedCount(b.id) - finishedCount(a.id) || a.key.localeCompare(b.key))[0];
  return [steady && describe(steady, "online-on-pace"), behind && describe(behind, "online-far-behind"), inPerson && describe(inPerson, "in-person-replacement")].filter(Boolean);
}
