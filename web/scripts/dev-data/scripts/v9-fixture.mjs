// Reusable developer-data script for applying a validated Edra V9 fixture and optional reviewed contextual text
// payload to a registered synthetic academy (and optional second granted academy for Domain 1 shared student) through
// Edra's typed, idempotent dev:data operations. Never sends raw SQL, never lets model output write directly to the
// database, and keeps external deliveries suppressed.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { buildScenario } from "../../dev-academy/scenario.mjs";
import {
  DEFAULT_V9_FIXTURE_PATH,
  compileV9Fixture,
  resolveV9Horizon,
} from "../../dev-academy/v9/compiler.mjs";
import { V9_RECIPE_VERSION } from "../../dev-academy/v9/schema.mjs";

export const description = "Apply a validated V9 multi-domain fixture and contextual text payload idempotently via typed dev:data operations";
export const writes = true;
export const params = {
  fixture: { description: "Path to a reviewed V9 fixture JSON file (defaults to checked-in V9 sample fixture)", default: DEFAULT_V9_FIXTURE_PATH },
  text: { description: "Optional path to a reviewed V9 text payload JSON file (defaults to deterministic offline fallback templates)" },
  referenceDate: { description: "Explicit YYYY-MM-DD horizon override (defaults to actual execution date in Africa/Cairo)" },
  seed: { description: "Scenario seed for deterministic compilation", default: "edra-20-v1" },
  secondary: { description: "Optional second granted academy slug for Domain 1 shared multi-academy student linking" },
};

function readJson(path, label) {
  try {
    return JSON.parse(readFileSync(resolve(path), "utf8"));
  } catch (error) {
    throw new Error(`Failed to read ${label} JSON (${path}): ${error.message}`);
  }
}

export default async function run(ctx, { fixture: fixturePath, text: textPath, referenceDate, seed, secondary }) {
  const primarySlug = ctx.context.academy.slug;
  const granted = ctx.context.academies ?? [];

  let secondaryAcademy = null;
  if (secondary) {
    secondaryAcademy = granted.find((item) => item.slug === secondary || item.id === secondary || item.runId === secondary) ?? null;
    if (!secondaryAcademy) {
      throw new Error(`Secondary academy "${secondary}" is not covered by the current CLI grant.`);
    }
    if (secondaryAcademy.slug === primarySlug) {
      throw new Error("Secondary academy must differ from the selected primary academy.");
    }
  }

  // 1. Resolve horizon (actual execution clock unless explicitly overridden) and compile + validate fixture & text payload.
  const horizon = resolveV9Horizon({ referenceDate: referenceDate || null });
  const rawFixture = readJson(fixturePath, "fixture");
  const rawText = textPath ? readJson(textPath, "text payload") : null;

  const baseScenario = buildScenario({
    recipeVersion: "edra-dev-v8",
    seed,
    referenceDate: horizon.referenceDate,
  });
  const compiledResult = compileV9Fixture({
    fixture: rawFixture,
    scenario: { ...baseScenario, config: { ...baseScenario.config, recipeVersion: V9_RECIPE_VERSION } },
    textPayload: rawText,
    recipeVersion: V9_RECIPE_VERSION,
    seed,
    referenceDate: horizon.referenceDate,
  });
  if (!compiledResult.valid) {
    const summary = compiledResult.errors.slice(0, 6).map((e) => `${e.path} [${e.code}]: ${e.message}`).join("; ");
    throw new Error(`V9 fixture validation failed (${compiledResult.errors.length} issue(s)): ${summary}`);
  }
  const { compiled } = compiledResult;
  const { domains } = compiled;

  // 2. Read live target records in the selected synthetic academy via authorized domain reads.
  const [staffList, studentList, groupData, lessonList, concernList] = await Promise.all([
    ctx.call("staff", {}),
    ctx.call("students", {}),
    ctx.call("groups", {}),
    ctx.call("lessons", { limit: 50 }),
    ctx.call("concerns", {}),
  ]);

  const manager = staffList.find((s) => ["owner", "head_admin", "admin"].includes(s.role));
  const instructors = staffList.filter((s) => s.role === "instructor");
  const activeGroups = groupData.groups ?? [];
  const publishedLessons = lessonList.filter((l) => l.state === "published");

  const staffByKey = new Map();
  if (manager) {
    staffByKey.set("staff:owner", staffList.find((s) => s.role === "owner") ?? manager);
    staffByKey.set("staff:head-admin", staffList.find((s) => s.role === "head_admin") ?? manager);
    staffByKey.set("staff:admin", staffList.find((s) => s.role === "admin") ?? manager);
  }
  instructors.forEach((inst, idx) => staffByKey.set(`staff:instructor-${idx + 1}`, inst));

  const studentByKey = new Map();
  const findStudent = (studentKey) => {
    const logical = `account:${studentKey}`;
    const exact = studentList.find((s) => s.logicalId === logical);
    if (exact) return exact;
    const ordinal = Number(studentKey.replace(/^student:/, "")) - 1;
    return Number.isInteger(ordinal) && ordinal >= 0 ? (studentList[ordinal] ?? studentList[0] ?? null) : (studentList[0] ?? null);
  };
  for (const key of ["student:01", "student:02", "student:03", "student:05", "student:07", "student:09", "student:11"]) {
    const resolved = findStudent(key);
    if (resolved) studentByKey.set(key, resolved);
  }

  const groupByKey = new Map();
  const groupKeys = ["group:prep-3-a-1", "group:prep-3-a-2", "group:prep-3-a-3", "group:prep-3-b-1"];
  groupKeys.forEach((gk, idx) => {
    if (activeGroups[idx]) groupByKey.set(gk, activeGroups[idx]);
  });

  const report = {
    horizon: compiled.metadata.horizon,
    fixtureKey: compiled.fixtureKey,
    planHash: compiled.metadata.planHash,
    textProvenance: compiled.metadata.textProvenance,
    externalDeliverySuppressed: true,
    primaryAcademy: primarySlug,
    secondaryAcademy: secondaryAcademy?.slug ?? null,
    domains: {
      sharedMultiAcademyStudent: [],
      announcementsAndNotifications: { scopes: [], announcements: [], activity: [] },
      concernsAndMessaging: [],
      lifecycleEdgeCases: { notes: [] },
    },
    transactionalLoaderOnly: compiled.applyPlan.transactionalLoaderSections,
  };

  // Domain 1: Shared multi-academy student (runs when a second granted academy is provided).
  if (secondaryAcademy) {
    const [secondaryStudents, secondaryGroups, secondaryLessons] = await Promise.all([
      ctx.call("students", {}, { academy: secondaryAcademy.slug }),
      ctx.call("groups", {}, { academy: secondaryAcademy.slug }),
      ctx.call("lessons", { limit: 50 }, { academy: secondaryAcademy.slug }),
    ]);
    for (const sh of domains.sharedMultiAcademyStudent.students) {
      const sourceStudent = studentByKey.get(sh.sourceStudentKey);
      if (!sourceStudent) continue;
      const existing = secondaryStudents.find((entry) => entry.logicalId === sh.targetLogicalAccountKey) ?? null;
      let targetRecordId = existing?.studentRecordId ?? null;
      let linkOutcome = existing ? "already_linked" : "planned";

      if (!existing) {
        const targetGroup = sh.secondaryAcademy.participationType === "in_person"
          ? (secondaryGroups.groups ?? []).find((g) => g.levelId === sh.secondaryAcademy.levelKey)
          : null;
        const linkRes = await ctx.call("shared-student.link", {
          sourceAcademy: primarySlug,
          sourceStudentRecordId: sourceStudent.studentRecordId,
          logicalId: sh.targetLogicalAccountKey,
          levelId: sh.secondaryAcademy.levelKey,
          trackId: targetGroup?.trackId ?? null,
          participationType: sh.secondaryAcademy.participationType,
          primaryGroupId: targetGroup?.id ?? null,
          key: ctx.key(`v9:shared-student:${sh.key}`),
        }, { academy: secondaryAcademy.slug });
        targetRecordId = linkRes.studentRecordId ?? null;
        linkOutcome = linkRes.planned ? "planned" : "linked";
      }

      const secPublished = secondaryLessons.filter((l) => l.state === "published" && l.levelId === sh.secondaryAcademy.levelKey);
      const progressApplied = [];
      let noteOutcome = "planned";
      if (targetRecordId && (ctx.apply || existing)) {
        for (const [idx, ls] of sh.secondaryAcademy.activity.lessonStates.entries()) {
          const targetLesson = secPublished[idx];
          if (!targetLesson) continue;
          const res = await ctx.call("progress.set", {
            studentRecordId: targetRecordId,
            lessonId: targetLesson.id,
            state: ls.state,
            key: ctx.key(`v9:shared-progress:${sh.key}:${idx}`),
          }, { academy: secondaryAcademy.slug });
          progressApplied.push({ lessonId: targetLesson.id, state: ls.state, outcome: res.planned ? "planned" : (res.outcome ?? "applied") });
        }
        if (sh.secondaryAcademy.activity.noteBody) {
          const noteRes = await ctx.call("note.create", {
            key: ctx.key(`v9:shared-note:${sh.key}`),
            studentRecordId: targetRecordId,
            body: sh.secondaryAcademy.activity.noteBody,
            student: sh.secondaryAcademy.activity.noteVisibility.student,
            parent: sh.secondaryAcademy.activity.noteVisibility.parent,
          }, { academy: secondaryAcademy.slug });
          noteOutcome = noteRes.planned ? "planned" : "saved";
        }
      }
      report.domains.sharedMultiAcademyStudent.push({
        key: sh.key,
        personaKey: sh.personaKey,
        primaryAcademy: primarySlug,
        secondaryAcademy: secondaryAcademy.slug,
        linkOutcome,
        progressApplied,
        noteOutcome,
      });
    }
  } else {
    report.domains.sharedMultiAcademyStudent.push({
      skipped: true,
      reason: "Pass --param secondary=<slug> with a multi-academy grant to link the shared student across two live academies.",
    });
  }

  // Domains 3 & 8: Instructor scopes, announcements (draft/scheduled/published/corrected/withdrawn), and activity.
  if (manager) {
    for (const sc of domains.announcementsAndNotifications.instructorScopes) {
      const instructor = staffByKey.get(sc.instructorStaffKey);
      const actor = staffByKey.get(sc.assignedByStaffKey) ?? manager;
      if (!instructor) continue;
      const items = sc.items
        .map((it) => (it.kind === "level" ? { kind: "level", id: it.targetKey } : groupByKey.get(it.targetKey) ? { kind: "group", id: groupByKey.get(it.targetKey).id } : null))
        .filter(Boolean);
      const res = await ctx.call("announcement-as.apply", {
        key: ctx.key(`v9:scope:${sc.instructorStaffKey}`),
        account: actor.account,
        command: "scope",
        instructor: instructor.account,
        items,
      });
      report.domains.announcementsAndNotifications.scopes.push({
        instructor: instructor.account,
        itemsCount: items.length,
        outcome: res.planned ? "planned" : "applied",
      });
    }

    const announcementIds = new Map();
    for (const ann of domains.announcementsAndNotifications.announcements) {
      const author = staffByKey.get(ann.authorStaffKey) ?? manager;
      const announcementId = ctx.key(`v9:announcement-id:${ann.key}`);
      announcementIds.set(ann.key, announcementId);
      const targets = ann.targets.map((t) => {
        if (t.kind === "academy" || t.kind === "staff") return { kind: t.kind, id: null };
        if (t.kind === "level") return { kind: "level", id: t.targetKey };
        if (t.kind === "group") return groupByKey.get(t.targetKey) ? { kind: "group", id: groupByKey.get(t.targetKey).id } : null;
        if (t.kind === "student") return studentByKey.get(t.targetKey) ? { kind: "student", id: studentByKey.get(t.targetKey).studentRecordId } : null;
        return null;
      }).filter(Boolean);
      if (targets.length === 0) continue;

      const action = ann.state === "draft" ? "draft" : ann.state === "scheduled" ? "schedule" : "publish";
      const saved = await ctx.call("announcement-as.apply", {
        key: ctx.key(`v9:announcement-save:${ann.key}`),
        account: author.account,
        command: "save",
        announcementId,
        announcement: {
          title: ann.title,
          body: ann.body,
          mode: ann.mode,
          delivery: ann.delivery,
          targets,
        },
        action,
        scheduledFor: ann.state === "scheduled" ? ann.scheduledFor : null,
      });

      let corrected = false;
      let withdrawn = false;
      if (ctx.apply && ann.correctionTitle && ann.correctionBody) {
        await ctx.call("announcement-as.apply", {
          key: ctx.key(`v9:announcement-correct:${ann.key}`),
          account: author.account,
          command: "correct",
          announcementId,
          title: ann.correctionTitle,
          body: ann.correctionBody,
        });
        corrected = true;
      }
      if (ctx.apply && ann.state === "withdrawn") {
        await ctx.call("announcement-as.apply", {
          key: ctx.key(`v9:announcement-withdraw:${ann.key}`),
          account: author.account,
          command: "withdraw",
          announcementId,
        });
        withdrawn = true;
      }
      if (ctx.apply && ann.state === "published" && ann.activity.length > 0) {
        const entries = ann.activity.map((act) => {
          if (act.kind === "staff") {
            const stf = staffByKey.get(act.recipientKey);
            return stf ? { kind: "staff", account: stf.account, read: act.read, emoji: act.emoji } : null;
          }
          const stu = studentByKey.get(act.recipientKey);
          return stu ? { kind: act.kind, id: stu.studentRecordId, read: act.read, emoji: act.emoji } : null;
        }).filter(Boolean);
        if (entries.length > 0) {
          await ctx.call("announcement-activity.set", {
            key: ctx.key(`v9:announcement-activity:${ann.key}`),
            announcementId,
            entries,
          });
          report.domains.announcementsAndNotifications.activity.push({ key: ann.key, entries: entries.length });
        }
      }

      report.domains.announcementsAndNotifications.announcements.push({
        key: ann.key,
        announcementId,
        state: ann.state,
        corrected,
        withdrawn,
        outcome: saved.planned ? "planned" : (saved.state ?? "applied"),
      });
    }
  }

  // Domain 4: Concerns and contextual message backfill into an accessible concern (Staff room by default).
  const staffRoom = concernList.find((c) => c.staffRoom) ?? concernList[0] ?? null;
  if (staffRoom) {
    const sampleRecords = [];
    for (const kind of ["student", "group", "content_lesson"]) {
      const found = (await ctx.call("records.search", { concernId: staffRoom.id, kind, query: "" }))
        .find((item) => item.label !== null);
      if (found) sampleRecords.push({ kind: found.kind, id: found.id });
    }
    if (sampleRecords.length > 0) {
      for (const con of domains.concernsAndMessaging.concerns) {
        for (const msg of con.messages) {
          const sent = await ctx.call("concern.message", {
            concernId: staffRoom.id,
            key: ctx.key(`v9:concern-msg:${msg.key}`),
            body: msg.body,
            records: sampleRecords.slice(0, Math.max(1, Math.min(msg.attachedRecords.length || 1, sampleRecords.length))),
          });
          report.domains.concernsAndMessaging.push({
            concernKey: con.key,
            messageKey: msg.key,
            outcome: sent.planned ? "planned" : "sent",
          });
        }
      }
    }
  }

  // Domain 7: Academic notes (non-deleted notes applied with contextual text and visibility flags).
  for (const nt of domains.lifecycleEdgeCases.academicNotes.filter((n) => !n.deleted)) {
    const stu = studentByKey.get(nt.studentKey);
    if (!stu) continue;
    const saved = await ctx.call("note.create", {
      key: ctx.key(`v9:note:${nt.key}`),
      studentRecordId: stu.studentRecordId,
      body: nt.body,
      student: nt.studentVisible,
      parent: nt.parentVisible,
    });
    report.domains.lifecycleEdgeCases.notes.push({
      key: nt.key,
      studentRecordId: stu.studentRecordId,
      studentVisible: nt.studentVisible,
      parentVisible: nt.parentVisible,
      outcome: saved.planned ? "planned" : "saved",
    });
  }

  // Domain 2: Optional sample progress update on first published lesson if available.
  if (publishedLessons[0] && studentByKey.get("student:01")) {
    await ctx.call("progress.set", {
      studentRecordId: studentByKey.get("student:01").studentRecordId,
      lessonId: publishedLessons[0].id,
      state: "completed",
      key: ctx.key("v9:primary-progress:student-01"),
    });
  }

  return report;
}
