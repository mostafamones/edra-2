// edra-dev-v8 curriculum: each level's program is an ordered tree of topic sections. Every teaching week publishes
// one lesson shortly before its first session; every session of that week (and the make-up of a skipped one) records
// it as taught. The week's level-wide assignment is attached to that lesson. Monthly level revision sessions teach a
// Revision-type lesson carrying a cumulative online exam. Missed sessions are sometimes made up in another group's
// session that taught the same lesson, recorded as official replacement attendance.
import { addDays, cairoDate, cairoToUtcMs, iso } from "./time.mjs";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const MINUTE = 60_000;
const ACCESS_DAYS = 14;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
// Sections whose lessons must be finished in order; the others leave the order to the student.
const ORDERED = new Set(["Programming Foundations"]);

const pad2 = (n) => String(n).padStart(2, "0");

export function addCurriculum(scenario, rand, content) {
  const { config } = scenario;
  const yearStartMs = Date.parse(config.academicYear.startsAt);
  const refMs = cairoToUtcMs(config.referenceDate, "00:00");
  const firstWeek = config.teachingWeeks.firstStartsOn;
  const weekOf = (date) => Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${firstWeek}T00:00:00Z`)) / (7 * DAY));
  const instructors = scenario.staff.filter((s) => s.role === "instructor" && !s.placeholder);
  const schedules = new Map(scenario.schedules.map((s) => [s.id, s]));
  const groupLevel = new Map(scenario.groups.map((g) => [g.id, g.levelKey]));
  const placement = new Map(scenario.placements.map((p) => [p.studentId, p]));
  const studentById = new Map(scenario.students.map((s) => [s.id, s]));
  const levels = [...new Set(scenario.groups.map((g) => g.levelKey))];
  const weeks = config.teachingWeeks.count;

  // Every group session teaches its week's lesson; a make-up teaches the lesson of the session it replaces.
  const weekIndexOf = (session) => {
    const schedule = schedules.get(session.scheduleId);
    return schedule?.skippedOn ? weekOf(schedule.skippedOn) : session.week - 1;
  };
  const revisionSessions = scenario.sessions.filter((s) => s.audience === "level");

  const sections = [], units = [], assets = [], sessionContent = [];
  for (const levelKey of levels) {
    const weekly = scenario.assignments.filter((a) => a.audience === "level" && a.levelKey === levelKey);
    const course = (ordinal) => content.assignment({ key: `lesson-topic:${levelKey}:${ordinal}`, levelKey, ordinal });
    // Topic titles follow the course order the weekly assignments use: two lessons per topic (explanation, practice).
    const plan = Array.from({ length: weeks + 2 }, (_, w) => {
      const topic = course(Math.floor(w / 2));
      const round = Math.floor(Math.floor(w / 2) / 7);
      const section = round ? "Extension" : topic.pack === "foundations" ? "Programming Foundations" : topic.unit;
      return { w, section, title: `${topic.unit}${w % 2 ? ": practice" : ""}${round ? ` (extension ${round})` : ""}` };
    });
    const sectionNames = [...new Set(plan.map((p) => p.section)), "Revision"];
    const sectionIds = new Map(sectionNames.map((name, position) => {
      const key = `section:${levelKey}:${position + 1}`;
      sections.push({ id: rand.uuid(key), key, levelKey, name, requireOrder: ORDERED.has(name), position });
      return [name, rand.uuid(key)];
    }));
    const positions = new Map();
    const place = (name) => {
      const position = positions.get(name) ?? 0;
      positions.set(name, position + 1);
      return { sectionId: name ? sectionIds.get(name) : null, position: name ? position : sectionNames.length + position };
    };
    const lesson = ({ key, title, description, state, publishedMs, section, videos, assessments = [], type = null, optionalReview = false, plannedDate = null }) => {
      const createdMs = Math.max(yearStartMs, (publishedMs ?? refMs - 2 * DAY) - 4 * DAY);
      const items = [];
      for (let v = 0; v < videos; v++) {
        const asset = {
          id: rand.uuid(`${key}:video${v + 1}`), key: `${key}:video${v + 1}`, unitKey: key, name: `${title} video ${v + 1}`,
          durationSeconds: 420 + Math.floor(rand.unit(`${key}:video${v + 1}:duration`) * 1080),
        };
        assets.push(asset);
        items.push({ id: rand.uuid(`${key}:explanation${v + 1}`), kind: "explanation", title: videos > 1 ? `${title} explained, part ${v + 1}` : `${title} explained`, assetId: asset.id });
      }
      for (const a of assessments) items.push({ id: rand.uuid(`${key}:${a.id}`), kind: "assessment", title: a.title, assessmentKind: a.kind, assessmentId: a.id });
      const unit = {
        id: rand.uuid(key), key, levelKey, title, description, state, accessDays: ACCESS_DAYS, type, optionalReview,
        createdById: instructors[units.length % instructors.length].id, createdAt: iso(createdMs),
        publishedAt: publishedMs === null ? null : iso(publishedMs), plannedPublicationDate: plannedDate, ...place(section),
        items, assetId: items[0].assetId, assignmentId: assessments.find((a) => a.kind === "assignment")?.id ?? null,
      };
      units.push(unit);
      return unit;
    };

    // Weekly lessons: taught ones are published 26 hours before their first session; the next two wait in review/draft.
    const taught = new Map(); // week index -> lesson
    const levelSessions = scenario.sessions.filter((s) => s.groupId && groupLevel.get(s.groupId) === levelKey);
    plan.forEach(({ w, section, title }) => {
      const sessionsOfWeek = levelSessions.filter((s) => weekIndexOf(s) === w);
      const key = `lesson:${levelKey}:w${pad2(w + 1)}`;
      if (w >= weeks) {
        const draft = w === weeks + 1;
        lesson({ key, title, description: `${title} for the coming week.`, state: draft ? "draft" : "review", publishedMs: null, section,
          videos: 1, plannedDate: draft ? addDays(config.referenceDate, 7) : null });
        return;
      }
      if (!sessionsOfWeek.length) throw new Error(`No session teaches week ${w + 1} of ${levelKey}`);
      const firstMs = Math.min(...sessionsOfWeek.map((s) => Date.parse(s.startsAt)));
      const attached = weekly.filter((a) => a.week === w + 1).map((a) => ({ kind: "assignment", id: a.id, title: a.title }));
      const unit = lesson({
        key, title, description: `${title}: explanation and worked examples.`, state: w === 3 ? "published_edited" : "published",
        publishedMs: Math.max(yearStartMs + HOUR, firstMs - 26 * HOUR), section, videos: rand.unit(`${key}:videos`) < 0.3 ? 2 : 1,
        assessments: attached,
      });
      taught.set(w, unit);
      for (const s of sessionsOfWeek) sessionContent.push({ sessionId: s.id, lessonIds: [unit.id], savedAt: iso(Date.parse(s.startsAt) + 10 * MINUTE), savedById: s.startedById });
    });
    // An old setup guide that was published at the start of the year and archived once the course moved on.
    lesson({ key: `lesson:${levelKey}:setup`, title: "Setting up your editor", description: "Retired setup guide.", state: "archived",
      publishedMs: null, section: null, videos: 1 });

    // Monthly revision: a Revision-type lesson taught at the level's revision session, with a cumulative online exam.
    for (const session of revisionSessions.filter((s) => s.levelKey === levelKey)) {
      const date = cairoDate(Date.parse(session.startsAt));
      const month = MONTHS[Number(date.slice(5, 7)) - 1];
      const key = `lesson:${levelKey}:revision:${date.slice(0, 7)}`;
      const opensMs = cairoToUtcMs(date, "20:00");
      const closesMs = cairoToUtcMs(addDays(date, 2), "20:00");
      const exams = [];
      // Only exams whose results settle before the reference date are seeded.
      if (closesMs + 2 * DAY < refMs) {
        const examKey = `exam:cumulative:${levelKey}:${date.slice(0, 7)}`;
        const exam = {
          id: rand.uuid(examKey), key: examKey, kind: "historical", audience: "level", levelKey, groupIds: [], week: session.week,
          opensAt: iso(opensMs), scheduledClosesAt: iso(closesMs), closesAt: iso(closesMs + 2 * MINUTE), timerMinutes: 60,
          ...content.practiceExam({ key: examKey, levelKey }),
        };
        exam.title = `Cumulative exam: ${month}`;
        scenario.exams.push(exam);
        addExamResults(scenario, rand, exam, placement, studentById);
        exams.push({ kind: "exam", id: exam.id, title: exam.title });
      }
      const unit = lesson({
        key, title: `${month} revision`, description: `Revision of everything taught up to ${month}.`, state: "published",
        publishedMs: Date.parse(session.startsAt) - 2 * DAY, section: "Revision", videos: 2, assessments: exams, type: "revision", optionalReview: true,
      });
      sessionContent.push({ sessionId: session.id, lessonIds: [unit.id], savedAt: iso(Date.parse(session.startsAt) + 10 * MINUTE), savedById: session.startedById });
    }
  }
  sessionContent.sort((a, b) => a.savedAt.localeCompare(b.savedAt) || a.sessionId.localeCompare(b.sessionId));
  scenario.library = { sections, units, assets, grants: [], progress: [], opens: [], finishes: [], outcomes: [] };
  scenario.sessionContent = sessionContent;
  addReplacements(scenario, rand);
}

// Cumulative exams are online for every enrolled student of the level; the answer model fills attempts and marks.
function addExamResults(scenario, rand, exam, placement, studentById) {
  const owner = scenario.staff.find((s) => s.role === "instructor" && !s.placeholder).id;
  for (const p of scenario.placements) {
    if (p.levelKey !== exam.levelKey || p.enrolledAt > exam.opensAt) continue;
    const student = studentById.get(p.studentId);
    const key = `exam-result:${exam.key}:${student.key}`;
    const chance = Math.min(0.97, Math.max(0.2, student.profile.ability / 100 + 0.12 - 0.15 * rand.unit(`${key}:habit`)));
    const sat = rand.unit(`${key}:sat`) < chance;
    scenario.examResults.push({
      id: rand.uuid(key), key, examId: exam.id, studentId: student.id, state: sat ? "announced" : "missing",
      receivedAt: sat ? iso(Date.parse(exam.opensAt) + 50 * MINUTE) : null, gradedAt: null, announcedAt: null,
      gradedById: sat ? owner : null, components: null, total: null,
    });
  }
}

// An unexcused absence whose lesson the student did not attend elsewhere may be made up in another group's later
// session of the same level that taught the same lesson, within a week. The student joins that roster as
// unexpected, attends, and staff record the replacement after both sheets are published.
function addReplacements(scenario, rand) {
  const sessions = new Map(scenario.sessions.map((s) => [s.id, s]));
  const taught = new Map(scenario.sessionContent.map((c) => [c.sessionId, c.lessonIds[0]]));
  const publication = new Map(scenario.attendancePublications.map((p) => [p.sessionId, p]));
  const schedules = new Map(scenario.schedules.map((s) => [s.id, s]));
  const groupLevel = new Map(scenario.groups.map((g) => [g.id, g.levelKey]));
  const placement = new Map(scenario.placements.map((p) => [p.studentId, p]));
  const students = new Map(scenario.students.map((s) => [s.id, s]));
  // v8 rosters name their origin: expected for mandatory sessions, eligible for optional ones (level revisions).
  for (const entry of scenario.roster) entry.origin = schedules.get(sessions.get(entry.sessionId).scheduleId).mandatory ? "expected" : "eligible";
  const onRoster = new Set(scenario.roster.map((r) => `${r.sessionId}:${r.studentId}`));
  const attended = new Set();
  for (const p of scenario.attendancePublications) {
    for (const item of p.items) if (["present", "late"].includes(item.status) && taught.has(p.sessionId)) attended.add(`${item.studentId}:${taught.get(p.sessionId)}`);
  }
  const groupSessions = scenario.sessions.filter((s) => s.groupId).sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.key.localeCompare(b.key));
  const replacements = [];
  for (const original of groupSessions) {
    if (!schedules.get(original.scheduleId)?.mandatory) continue;
    const lessonId = taught.get(original.id);
    for (const item of publication.get(original.id).items) {
      if (item.status !== "absent" || attended.has(`${item.studentId}:${lessonId}`)) continue;
      const student = students.get(item.studentId);
      const key = `replacement:${original.key}:${student.key}`;
      const chance = student.profile.submission === "diligent" ? 0.55 : student.profile.submission === "careless" ? 0.2 : 0.35;
      if (rand.unit(`${key}:chance`) >= chance) continue;
      const level = groupLevel.get(original.groupId);
      const target = groupSessions.find((s) => s.groupId !== original.groupId && groupLevel.get(s.groupId) === level
        && taught.get(s.id) === lessonId && s.startsAt >= original.endsAt
        && Date.parse(s.startsAt) - Date.parse(original.endsAt) < 7 * DAY && !onRoster.has(`${s.id}:${student.id}`)
        && placement.get(student.id).enrolledAt <= s.startsAt);
      if (!target) continue;
      const rosterKey = `roster:${target.key}:${student.key}`;
      const entry = { id: rand.uuid(rosterKey), key: rosterKey, sessionId: target.id, studentId: student.id, origin: "unexpected" };
      scenario.roster.push(entry);
      onRoster.add(`${target.id}:${student.id}`);
      const status = rand.unit(`${key}:late`) < 0.15 ? "late" : "present";
      const itemKey = `attendance-item:${target.key}:${student.key}`;
      const targetPublication = publication.get(target.id);
      targetPublication.items.push({ id: rand.uuid(itemKey), key: itemKey, rosterId: entry.id, studentId: student.id, status });
      attended.add(`${student.id}:${lessonId}`);
      const recordedMs = Math.max(Date.parse(targetPublication.publishedAt), Date.parse(publication.get(original.id).publishedAt)) + 20 * MINUTE;
      replacements.push({
        id: rand.uuid(key), key, studentId: student.id, originalSessionId: original.id, replacementSessionId: target.id,
        lessonIds: [lessonId], recordedAt: iso(recordedMs), recordedById: target.startedById, status,
      });
    }
  }
  scenario.replacements = replacements;
}
