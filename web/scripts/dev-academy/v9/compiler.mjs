// Deterministic V9 fixture compiler, horizon resolver, reference/invariant verifier, and offline text fallback builder.
// Pure core (file loaders are explicit helpers); no network, no database access, no external npm dependencies.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { TIMEZONE, addDays, cairoDate, cairoToUtcMs, isCalendarDate, iso } from "../time.mjs";
import {
  V9_DOMAINS,
  V9_FIXTURE_SCHEMA,
  V9_FIXTURE_SCHEMA_VERSION,
  V9_RECIPE_VERSION,
  V9_TEXT_PAYLOAD_SCHEMA,
  V9_TEXT_PAYLOAD_SCHEMA_VERSION,
  validateV9FixtureSchema,
  validateV9TextPayload,
} from "./schema.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_V9_FIXTURE_PATH = join(HERE, "fixtures", "default-v9.fixture.json");
export const DEFAULT_V9_TEXT_PATH = join(HERE, "fixtures", "default-v9-text.json");

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MIN_MS = 60_000;
const MANAGEMENT_ROLES = new Set(["owner", "head_admin", "admin"]);

export function loadDefaultV9Fixture() {
  return JSON.parse(readFileSync(DEFAULT_V9_FIXTURE_PATH, "utf8"));
}

export function loadDefaultV9TextPayload() {
  return JSON.parse(readFileSync(DEFAULT_V9_TEXT_PATH, "utf8"));
}

/**
 * Resolves the effective V9 horizon:
 *   - Explicit `referenceDate` (`--reference-date YYYY-MM-DD`) keeps reproducible tests and reviewed fixtures fixed.
 *   - Omitted `referenceDate` defaults to the actual execution date/time in Africa/Cairo (`source: "execution_clock"`).
 */
export function resolveV9Horizon({ referenceDate = null, now = new Date(), timezone = TIMEZONE } = {}) {
  const clock = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(clock.getTime())) throw new RangeError("Invalid execution clock timestamp");

  let effectiveDate;
  let source;
  if (referenceDate !== null && referenceDate !== undefined) {
    if (!isCalendarDate(referenceDate)) {
      throw new RangeError(`Reference date must be a real YYYY-MM-DD date, got ${referenceDate}`);
    }
    effectiveDate = referenceDate;
    source = "explicit";
  } else {
    effectiveDate = cairoDate(clock.getTime());
    source = "execution_clock";
  }

  const refYear = Number(effectiveDate.slice(0, 4));
  const firstYear = effectiveDate >= `${refYear}-08-16` ? refYear : refYear - 1;
  const startsOn = `${firstYear}-08-16`;
  const endsOn = `${firstYear + 1}-08-15`;
  const startsAt = iso(cairoToUtcMs(startsOn, "00:00"));
  const endsBefore = iso(cairoToUtcMs(addDays(endsOn, 1), "00:00"));
  const referenceCutoffAt = iso(cairoToUtcMs(effectiveDate, "00:00"));
  const historyThroughDate = addDays(effectiveDate, -1);

  return {
    referenceDate: effectiveDate,
    referenceCutoffAt,
    historyThroughDate,
    timezone,
    source,
    executedAt: source === "explicit" ? referenceCutoffAt : clock.toISOString(),
    academicYear: { startsOn, endsOn, startsAt, endsBefore },
  };
}

/** Deterministic UUID derived from recipe, seed, logical key (and optional runId). Never stored in fixture JSON. */
export function deriveV9Id(recipeVersion, seed, logicalKey, runId = null) {
  const input = runId ? `${runId}:${recipeVersion}:${seed}:v9:${logicalKey}` : `${recipeVersion}:${seed}:v9:${logicalKey}`;
  const hex = createHash("sha256").update(input).digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Deterministic RFC-4122-shaped invocation UUID for idempotent `dev:data` script replay on a given horizon. */
export function deriveV9InvocationId(recipeVersion, seed, referenceDate, planHash) {
  const hex = createHash("sha256").update(`${recipeVersion}:${seed}:${referenceDate}:${planHash}:invocation`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function stableHash(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function resolveTimeSpec(spec, referenceDate) {
  if (spec === null || spec === undefined) return null;
  if (spec.iso !== undefined) return new Date(spec.iso).toISOString();
  return iso(cairoToUtcMs(addDays(referenceDate, spec.dayOffset), spec.time));
}

function buildReferenceIndex(scenario) {
  const staffByKey = new Map(scenario.staff.map((s) => [s.key, s]));
  const studentsByKey = new Map(scenario.students.map((s) => [s.key, s]));
  const placementByStudentId = new Map(scenario.placements.map((p) => [p.studentId, p]));
  const groupsByKey = new Map(scenario.groups.map((g) => [g.key, g]));
  const levels = new Set(scenario.groups.map((g) => g.levelKey));
  const lessonsByKey = new Map((scenario.library?.units ?? []).map((u) => [u.key, u]));
  const assignmentsByKey = new Map(scenario.assignments.map((a) => [a.key, a]));
  const examsByKey = new Map(scenario.exams.map((e) => [e.key, e]));
  const sessionsByKey = new Map(scenario.sessions.map((s) => [s.key, s]));

  // Relative alias: `session:latest:<groupKey>` resolves to the latest ended session of that group up to the horizon.
  for (const group of scenario.groups) {
    const groupSessions = scenario.sessions
      .filter((s) => s.groupId === group.id)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    if (groupSessions.length > 0) {
      sessionsByKey.set(`session:latest:${group.key}`, groupSessions.at(-1));
    }
  }

  return {
    staffByKey,
    studentsByKey,
    placementByStudentId,
    groupsByKey,
    levels,
    lessonsByKey,
    assignmentsByKey,
    examsByKey,
    sessionsByKey,
  };
}

function expectedPermission(role, action, scopedGroups) {
  switch (action) {
    case "announcement.publish_academy":
    case "announcement.manage_scope":
    case "concern.manage_formal_links":
    case "staff.invite":
    case "student.suspend":
      return MANAGEMENT_ROLES.has(role);
    case "announcement.publish_scoped_group":
      return MANAGEMENT_ROLES.has(role) || (role === "instructor" && scopedGroups.size > 0);
    case "announcement.publish_out_of_scope_group":
      return MANAGEMENT_ROLES.has(role);
    case "marks.grade":
      return MANAGEMENT_ROLES.has(role) || role === "instructor";
    default:
      return false;
  }
}

/**
 * Generates deterministic, safe, redacted offline fallback text for every slot in the compiled fixture,
 * grounded in the effective horizon date and chronological record context.
 */
export function buildOfflineTextPayload({ fixtureKey, horizon, textSlots }) {
  const slots = textSlots.map((slot) => {
    const contextDate = slot.chronology.occurredOn ?? slot.chronology.scheduledOn ?? horizon.referenceDate;
    if (slot.kind === "announcement_body") {
      const baseTitle = `${slot.context.topicHint.slice(0, 110)}`;
      const audienceLabel = slot.context.mode === "staff"
        ? "staff members"
        : slot.context.delivery === "parents"
          ? "parents"
          : slot.context.delivery === "students"
            ? "students"
            : "students and parents";
      const timingPhrase = slot.context.state === "scheduled"
        ? `Scheduled for ${contextDate} (horizon ${horizon.referenceDate}).`
        : slot.context.state === "draft"
          ? `Prepared as a draft ahead of ${horizon.referenceDate}.`
          : slot.context.state === "withdrawn"
            ? `Initially posted on ${contextDate} and subsequently withdrawn.`
            : `Published for ${audienceLabel} on ${contextDate} (horizon through ${horizon.historyThroughDate}).`;
      const recordPhrase = slot.context.linkedRecordLabel ? ` Reference: ${slot.context.linkedRecordLabel}.` : "";
      const entry = {
        slotKey: slot.slotKey,
        kind: "announcement_body",
        title: baseTitle.length <= 150 ? baseTitle : baseTitle.slice(0, 150).trim(),
        text: `${slot.context.topicHint}. ${timingPhrase}${recordPhrase}`,
      };
      if (slot.expectsCorrection) {
        entry.correctionTitle = `${baseTitle.slice(0, 120)} (updated)`.trim();
        entry.correctionBody = `${slot.context.topicHint}. Updated on ${slot.chronology.correctedOn ?? contextDate} with confirmed schedule and hall details.`;
      }
      return entry;
    }

    if (slot.kind === "concern_message") {
      const seqNote = `Update ${slot.chronology.seq}/${slot.chronology.totalMessages} on ${contextDate}`;
      const linkedNote = slot.context.attachedRecordLabels.length
        ? ` Linked context: ${slot.context.attachedRecordLabels.join(", ")}.`
        : "";
      return {
        slotKey: slot.slotKey,
        kind: "concern_message",
        text: `${seqNote} (${slot.context.senderRole}): ${slot.context.topicHint}.${linkedNote}`,
      };
    }

    // academic_note
    const visibility = slot.context.studentVisible && slot.context.parentVisible
      ? "Shared student and parent check-in"
      : slot.context.studentVisible
        ? "Student-visible check-in"
        : "Internal staff follow-up";
    return {
      slotKey: slot.slotKey,
      kind: "academic_note",
      text: `${visibility} (${contextDate}, ${slot.context.academySubject}): ${slot.context.topicHint}.`,
    };
  });

  return {
    schema: V9_TEXT_PAYLOAD_SCHEMA,
    schemaVersion: V9_TEXT_PAYLOAD_SCHEMA_VERSION,
    fixtureKey,
    horizon: {
      referenceDate: horizon.referenceDate,
      historyThroughDate: horizon.historyThroughDate,
      timezone: horizon.timezone,
      source: horizon.source,
    },
    provenance: { mode: "offline", model: null },
    slots,
  };
}

/**
 * Compiles a reviewable V9 fixture JSON against the authoritative deterministic scenario:
 *   1. Validates the versioned schema (no raw UUIDs).
 *   2. Resolves logical references and derives deterministic UUIDs separately from the fixture JSON.
 *   3. Enforces date/horizon bounds, role/RLS rules, cross-academy isolation, shared-student isolation, and delivery suppression.
 *   4. Builds the redacted chronological text slot manifest and applies either a validated text payload or offline fallback templates.
 *   5. Produces a deterministic idempotent apply plan anchored to the effective horizon.
 */
export function compileV9Fixture({
  fixture,
  scenario,
  textPayload = null,
  recipeVersion = scenario?.config?.recipeVersion ?? V9_RECIPE_VERSION,
  seed = scenario?.config?.seed ?? "edra-20-v1",
  referenceDate = scenario?.config?.referenceDate ?? null,
  now = new Date(),
  runId = null,
}) {
  const schemaResult = validateV9FixtureSchema(fixture);
  if (!schemaResult.valid) {
    return { valid: false, errors: schemaResult.errors, compiled: null };
  }

  const horizon = resolveV9Horizon({
    referenceDate: referenceDate ?? scenario?.config?.referenceDate ?? null,
    now,
  });
  const errors = [];
  const fail = (path, code, message) => errors.push({ path, code, message });
  const idOf = (logicalKey) => deriveV9Id(recipeVersion, seed, logicalKey, runId);

  const refs = buildReferenceIndex(scenario);
  const yearStartMs = Date.parse(horizon.academicYear.startsAt);
  const yearEndMs = Date.parse(horizon.academicYear.endsBefore);
  const refCutoffMs = Date.parse(horizon.referenceCutoffAt);

  const checkInYear = (isoTime, path) => {
    const t = Date.parse(isoTime);
    if (!(t >= yearStartMs && t < yearEndMs)) {
      fail(path, "outside_academic_year", `${isoTime} falls outside academic year ${horizon.academicYear.startsOn}..${horizon.academicYear.endsOn}`);
    }
  };
  const checkHistorical = (isoTime, path) => {
    checkInYear(isoTime, path);
    if (Date.parse(isoTime) >= refCutoffMs) {
      fail(path, "after_reference_horizon", `historical event ${isoTime} must precede horizon ${horizon.referenceDate}`);
    }
  };
  const checkFutureOrOpen = (isoTime, path) => {
    checkInYear(isoTime, path);
    if (Date.parse(isoTime) < refCutoffMs) {
      fail(path, "before_reference_horizon", `future/scheduled event ${isoTime} must be on or after horizon ${horizon.referenceDate}`);
    }
  };

  // Academies map
  const primaryAcademy = {
    ...fixture.academies.primary,
    id: scenario.academy.id,
    role: "primary",
  };
  const secondaryAcademy = {
    ...fixture.academies.secondary,
    id: idOf(fixture.academies.secondary.key),
    role: "secondary",
  };
  const academiesByKey = new Map([
    [primaryAcademy.key, primaryAcademy],
    [secondaryAcademy.key, secondaryAcademy],
  ]);

  const requireAcademy = (academyKey, path) => {
    const found = academiesByKey.get(academyKey);
    if (!found) fail(path, "unknown_academy", `unknown academy key "${academyKey}"`);
    return found ?? null;
  };
  const requireStaff = (staffKey, path) => {
    const found = refs.staffByKey.get(staffKey);
    if (!found || found.placeholder) fail(path, "unknown_staff", `unknown generated staff key "${staffKey}"`);
    return found && !found.placeholder ? found : null;
  };
  const requireStudent = (studentKey, path) => {
    const found = refs.studentsByKey.get(studentKey);
    if (!found) fail(path, "unknown_student", `unknown student key "${studentKey}"`);
    return found ?? null;
  };
  const checkAfterEnrollment = (studentKey, isoTime, path, enrolledOverrideMs = null) => {
    const student = refs.studentsByKey.get(studentKey);
    if (!student) return;
    const enrolledMs = enrolledOverrideMs ?? Date.parse(refs.placementByStudentId.get(student.id)?.enrolledAt ?? horizon.academicYear.startsAt);
    if (Date.parse(isoTime) < enrolledMs) {
      fail(path, "precedes_enrollment", `event ${isoTime} precedes enrollment of ${studentKey}`);
    }
  };

  // Pre-resolve Domain 8 staff roles, single-academy isolation, and suspensions so earlier domains can enforce RLS!
  const d8 = fixture.domains.staffRolesAndWorkflows;
  const staffAcademyByKey = new Map();
  const staffRoleByKey = new Map();
  const suspendedStaffAt = new Map();
  const resolvedRoleAssignments = d8.roleAssignments.map((ra, i) => {
    const p = `$.domains.staffRolesAndWorkflows.roleAssignments[${i}]`;
    const academy = requireAcademy(ra.academyKey, `${p}.academyKey`);
    const staff = requireStaff(ra.staffKey, `${p}.staffKey`);
    if (staff && staff.role !== ra.role) {
      fail(`${p}.role`, "role_mismatch", `${ra.staffKey} has scenario role "${staff.role}", fixture declared "${ra.role}"`);
    }
    const existingAcademy = staffAcademyByKey.get(ra.staffKey);
    if (existingAcademy && existingAcademy !== ra.academyKey) {
      fail(`${p}.academyKey`, "staff_cross_academy_forbidden", `staff account "${ra.staffKey}" cannot belong to multiple academies (${existingAcademy} and ${ra.academyKey})`);
    }
    staffAcademyByKey.set(ra.staffKey, ra.academyKey);
    staffRoleByKey.set(ra.staffKey, ra.role);
    return {
      ...ra,
      staffId: staff?.id ?? null,
      academyId: academy?.id ?? null,
    };
  });

  const resolvedSuspendedStaff = d8.suspendedStaff.map((ss, i) => {
    const p = `$.domains.staffRolesAndWorkflows.suspendedStaff[${i}]`;
    const academy = requireAcademy(ss.academyKey, `${p}.academyKey`);
    const staff = requireStaff(ss.staffKey, `${p}.staffKey`);
    const actor = requireStaff(ss.suspendedByStaffKey, `${p}.suspendedByStaffKey`);
    if (actor && !MANAGEMENT_ROLES.has(actor.role)) {
      fail(`${p}.suspendedByStaffKey`, "rls_forbidden", `only management may suspend staff, got ${actor.role}`);
    }
    if (ss.staffKey === ss.suspendedByStaffKey) {
      fail(`${p}.staffKey`, "self_suspension_forbidden", "a staff member cannot suspend themselves");
    }
    const suspendedAt = resolveTimeSpec(ss.suspendedAt, horizon.referenceDate);
    checkHistorical(suspendedAt, `${p}.suspendedAt`);
    suspendedStaffAt.set(ss.staffKey, Date.parse(suspendedAt));
    return {
      id: idOf(`staff-suspension:${ss.staffKey}`),
      ...ss,
      academyId: academy?.id ?? null,
      staffId: staff?.id ?? null,
      suspendedById: actor?.id ?? null,
      suspendedAt,
    };
  });

  const checkStaffCanActAt = (staffKey, academyKey, isoTime, path, { requireManagement = false } = {}) => {
    const staff = requireStaff(staffKey, path);
    if (!staff) return null;
    if (requireManagement && !MANAGEMENT_ROLES.has(staff.role)) {
      fail(path, "rls_forbidden", `action requires management role (owner, head_admin, admin), got ${staff.role}`);
    }
    const assignedAcademy = staffAcademyByKey.get(staffKey);
    if (assignedAcademy && assignedAcademy !== academyKey && academyKey === primaryAcademy.key) {
      fail(path, "cross_academy_actor", `${staffKey} does not belong to ${academyKey}`);
    }
    const suspMs = suspendedStaffAt.get(staffKey);
    if (suspMs !== undefined && isoTime && Date.parse(isoTime) >= suspMs) {
      fail(path, "suspended_staff_actor", `${staffKey} cannot act at ${isoTime} after being suspended`);
    }
    return staff;
  };

  // Pre-resolve Domain 1: Shared multi-academy student
  const d1 = fixture.domains.sharedMultiAcademyStudent;
  if (d1.primaryAcademyKey !== primaryAcademy.key) {
    fail("$.domains.sharedMultiAcademyStudent.primaryAcademyKey", "academy_mismatch", `expected ${primaryAcademy.key}`);
  }
  if (d1.secondaryAcademyKey !== secondaryAcademy.key) {
    fail("$.domains.sharedMultiAcademyStudent.secondaryAcademyKey", "academy_mismatch", `expected ${secondaryAcademy.key}`);
  }
  const secondaryStudentsByKey = new Map();
  const textSlots = [];

  const resolvedSharedStudents = d1.students.map((s, i) => {
    const p = `$.domains.sharedMultiAcademyStudent.students[${i}]`;
    const student = requireStudent(s.sourceStudentKey, `${p}.sourceStudentKey`);
    const targetAcademy = requireAcademy(s.targetPlacement.academyKey, `${p}.targetPlacement.academyKey`);
    if (targetAcademy && targetAcademy.key === d1.primaryAcademyKey) {
      fail(`${p}.targetPlacement.academyKey`, "same_academy_share", "shared student target academy must differ from primary academy");
    }
    if (s.targetPlacement.participationType === "online_only" && s.targetPlacement.groupKey !== null) {
      fail(`${p}.targetPlacement.groupKey`, "invalid_online_group", "online_only shared student must have groupKey: null");
    }
    if (s.targetPlacement.participationType === "in_person" && !s.targetPlacement.groupKey) {
      fail(`${p}.targetPlacement.groupKey`, "missing_group", "in_person shared student needs a groupKey");
    }
    const enrolledAt = resolveTimeSpec(s.targetPlacement.enrolledAt, horizon.referenceDate);
    checkHistorical(enrolledAt, `${p}.targetPlacement.enrolledAt`);
    const recordedAt = resolveTimeSpec(s.secondaryActivity.recordedAt, horizon.referenceDate);
    checkHistorical(recordedAt, `${p}.secondaryActivity.recordedAt`);
    if (Date.parse(recordedAt) < Date.parse(enrolledAt)) {
      fail(`${p}.secondaryActivity.recordedAt`, "precedes_enrollment", "secondary activity precedes secondary enrollment");
    }

    const lessonStates = s.secondaryActivity.lessonStates.map((ls, j) => {
      const lesson = refs.lessonsByKey.get(ls.lessonKey);
      if (!lesson) fail(`${p}.secondaryActivity.lessonStates[${j}].lessonKey`, "unknown_lesson", `unknown lesson "${ls.lessonKey}"`);
      return {
        ...ls,
        lessonId: idOf(`${s.targetPlacement.academyKey}:${ls.lessonKey}`),
        lessonTitle: lesson?.title ?? ls.lessonKey,
      };
    });

    const primaryPlacement = student ? refs.placementByStudentId.get(student.id) : null;
    const secondaryProfileId = idOf(`${s.key}:secondary-profile`);
    const secondaryRecordId = idOf(`${s.key}:secondary-record`);
    const primaryProfileId = idOf(`${s.sourceStudentKey}:academy-profile`);
    const primaryRecordId = primaryPlacement?.id ?? idOf(`placement:${s.sourceStudentKey}`);

    if (secondaryRecordId === primaryRecordId || secondaryProfileId === primaryProfileId) {
      fail(p, "non_distinct_shared_records", "shared student must have distinct profile and annual record IDs per academy");
    }

    const resolved = {
      id: idOf(s.key),
      key: s.key,
      personaKey: s.personaKey ?? `shared:${s.sourceStudentKey.replace(/^student:/, "")}`,
      sourceStudentKey: s.sourceStudentKey,
      sharedAuthIdentityKey: student?.accountKey ?? `account:${s.sourceStudentKey}`,
      targetLogicalAccountKey: s.targetLogicalAccountKey,
      externalDeliverySuppressed: true,
      primaryAcademy: {
        academyKey: primaryAcademy.key,
        academyId: primaryAcademy.id,
        slug: primaryAcademy.slug,
        profileId: primaryProfileId,
        annualRecordId: primaryRecordId,
        levelKey: primaryPlacement?.levelKey ?? null,
        participationType: primaryPlacement?.mode === "online-only" ? "online_only" : "in_person",
        enrolledAt: primaryPlacement?.enrolledAt ?? null,
      },
      secondaryAcademy: {
        academyKey: secondaryAcademy.key,
        academyId: secondaryAcademy.id,
        slug: secondaryAcademy.slug,
        profileId: secondaryProfileId,
        annualRecordId: secondaryRecordId,
        levelKey: s.targetPlacement.levelKey,
        track: s.targetPlacement.track,
        participationType: s.targetPlacement.participationType,
        groupKey: s.targetPlacement.groupKey,
        enrolledAt,
        activity: {
          lessonStates,
          noteId: idOf(`${s.key}:note`),
          noteSlotKey: s.secondaryActivity.noteSlotKey,
          noteVisibility: s.secondaryActivity.noteVisibility,
          recordedAt,
        },
      },
    };
    secondaryStudentsByKey.set(s.sourceStudentKey, resolved);

    textSlots.push({
      slotKey: s.secondaryActivity.noteSlotKey,
      kind: "academic_note",
      expectsCorrection: false,
      chronology: {
        occurredAt: recordedAt,
        occurredOn: cairoDate(recordedAt),
        effectiveDate: horizon.referenceDate,
        historyThroughDate: horizon.historyThroughDate,
      },
      context: {
        academyKey: secondaryAcademy.key,
        academySubject: secondaryAcademy.subject,
        authorRole: "instructor",
        studentKey: s.sourceStudentKey,
        studentLevel: s.targetPlacement.levelKey,
        participationType: s.targetPlacement.participationType,
        studentVisible: s.secondaryActivity.noteVisibility.student,
        parentVisible: s.secondaryActivity.noteVisibility.parent,
        topicHint: `Multi-academy check-in for ${s.targetPlacement.levelKey} (${lessonStates.map((l) => `${l.lessonTitle}: ${l.state}`).join(", ")})`,
      },
    });
    return resolved;
  });

  const requireStudentInAcademy = (studentKey, academyKey, path) => {
    const student = requireStudent(studentKey, path);
    if (!student) return null;
    if (academyKey === secondaryAcademy.key && !secondaryStudentsByKey.has(studentKey)) {
      fail(path, "cross_academy_student", `${studentKey} is not enrolled in ${academyKey}`);
      return null;
    }
    return student;
  };

  // Domain 2: Student and parent access
  const d2 = fixture.domains.studentAndParentAccess;
  const resolvedAccessGrants = d2.accessGrants.map((g, i) => {
    const p = `$.domains.studentAndParentAccess.accessGrants[${i}]`;
    const academy = requireAcademy(g.academyKey, `${p}.academyKey`);
    const student = requireStudentInAcademy(g.studentKey, g.academyKey, `${p}.studentKey`);
    const lesson = refs.lessonsByKey.get(g.lessonKey);
    if (!lesson) fail(`${p}.lessonKey`, "unknown_lesson", `unknown lesson "${g.lessonKey}"`);
    const startsAt = resolveTimeSpec(g.startsAt, horizon.referenceDate);
    checkHistorical(startsAt, `${p}.startsAt`);
    checkAfterEnrollment(g.studentKey, startsAt, `${p}.startsAt`);
    const actor = checkStaffCanActAt(g.actorStaffKey, g.academyKey, startsAt, `${p}.actorStaffKey`, {
      requireManagement: g.kind === "staff" || g.state === "revoked",
    });
    const expiresAt = iso(Date.parse(startsAt) + g.durationDays * DAY_MS);
    checkInYear(expiresAt, `${p}.durationDays`);
    let revokedAt = null;
    if (g.state === "revoked") {
      if (!g.revokedAt) fail(`${p}.revokedAt`, "missing_revoked_at", "revoked grant requires revokedAt");
      else {
        revokedAt = resolveTimeSpec(g.revokedAt, horizon.referenceDate);
        checkHistorical(revokedAt, `${p}.revokedAt`);
        if (Date.parse(revokedAt) < Date.parse(startsAt)) fail(`${p}.revokedAt`, "revoked_before_start", "revokedAt must be on or after startsAt");
      }
    } else if (g.revokedAt !== null) {
      fail(`${p}.revokedAt`, "unexpected_revoked_at", `non-revoked grant (${g.state}) must have revokedAt: null`);
    }
    if (g.state === "active" && Date.parse(expiresAt) <= refCutoffMs) {
      fail(`${p}.durationDays`, "active_grant_expired", `active grant expires at ${expiresAt}, before horizon ${horizon.referenceDate}`);
    }
    if (g.state === "expired" && Date.parse(expiresAt) >= refCutoffMs) {
      fail(`${p}.durationDays`, "expired_grant_still_active", `expired grant must expire before horizon ${horizon.referenceDate}`);
    }
    return {
      id: idOf(g.key),
      ...g,
      academyId: academy?.id ?? null,
      studentId: student?.id ?? null,
      lessonId: lesson?.id ?? null,
      actorStaffId: actor?.id ?? null,
      startsAt,
      expiresAt,
      revokedAt,
    };
  });

  const resolvedSelfServeExtensions = d2.selfServeExtensions.map((ex, i) => {
    const p = `$.domains.studentAndParentAccess.selfServeExtensions[${i}]`;
    const academy = requireAcademy(ex.academyKey, `${p}.academyKey`);
    const student = requireStudentInAcademy(ex.studentKey, ex.academyKey, `${p}.studentKey`);
    const lesson = refs.lessonsByKey.get(ex.lessonKey);
    if (!lesson) fail(`${p}.lessonKey`, "unknown_lesson", `unknown lesson "${ex.lessonKey}"`);
    const grantedAt = resolveTimeSpec(ex.grantedAt, horizon.referenceDate);
    checkHistorical(grantedAt, `${p}.grantedAt`);
    checkAfterEnrollment(ex.studentKey, grantedAt, `${p}.grantedAt`);
    const expiresAt = iso(Date.parse(grantedAt) + ex.durationHours * HOUR_MS);
    checkInYear(expiresAt, `${p}.durationHours`);
    return {
      id: idOf(ex.key),
      ...ex,
      academyId: academy?.id ?? null,
      studentId: student?.id ?? null,
      lessonId: lesson?.id ?? null,
      grantedAt,
      expiresAt,
    };
  });

  const resolvedParentReportLinks = d2.parentReportLinks.map((pr, i) => {
    const p = `$.domains.studentAndParentAccess.parentReportLinks[${i}]`;
    const academy = requireAcademy(pr.academyKey, `${p}.academyKey`);
    const student = requireStudentInAcademy(pr.studentKey, pr.academyKey, `${p}.studentKey`);
    const createdAt = resolveTimeSpec(pr.createdAt, horizon.referenceDate);
    checkHistorical(createdAt, `${p}.createdAt`);
    const actor = checkStaffCanActAt(pr.createdByStaffKey, pr.academyKey, createdAt, `${p}.createdByStaffKey`, { requireManagement: true });
    let revokedAt = null;
    if (pr.state === "revoked") {
      if (!pr.revokedAt) fail(`${p}.revokedAt`, "missing_revoked_at", "revoked parent report link needs revokedAt");
      else {
        revokedAt = resolveTimeSpec(pr.revokedAt, horizon.referenceDate);
        checkHistorical(revokedAt, `${p}.revokedAt`);
        if (Date.parse(revokedAt) < Date.parse(createdAt)) fail(`${p}.revokedAt`, "revoked_before_created", "revokedAt must follow createdAt");
      }
    } else if (pr.revokedAt !== null) {
      fail(`${p}.revokedAt`, "unexpected_revoked_at", "active/rotated parent report link must have revokedAt: null");
    }
    return {
      id: idOf(pr.key),
      ...pr,
      academyId: academy?.id ?? null,
      studentId: student?.id ?? null,
      createdById: actor?.id ?? null,
      createdAt,
      revokedAt,
    };
  });

  const parentMessagingAcademy = requireAcademy(d2.parentMessaging.academyKey, "$.domains.studentAndParentAccess.parentMessaging.academyKey");
  d2.parentMessaging.consentedStudentKeys.forEach((sk, i) => {
    requireStudentInAcademy(sk, d2.parentMessaging.academyKey, `$.domains.studentAndParentAccess.parentMessaging.consentedStudentKeys[${i}]`);
  });

  const resolvedBookingLinks = d2.bookingLinks.map((bl, i) => {
    const p = `$.domains.studentAndParentAccess.bookingLinks[${i}]`;
    const academy = requireAcademy(bl.academyKey, `${p}.academyKey`);
    const createdAt = resolveTimeSpec(bl.createdAt, horizon.referenceDate);
    const expiresAt = resolveTimeSpec(bl.expiresAt, horizon.referenceDate);
    checkHistorical(createdAt, `${p}.createdAt`);
    if (bl.active) checkFutureOrOpen(expiresAt, `${p}.expiresAt`);
    else checkInYear(expiresAt, `${p}.expiresAt`);
    if (Date.parse(expiresAt) <= Date.parse(createdAt)) fail(`${p}.expiresAt`, "invalid_window", "expiresAt must follow createdAt");
    const actor = checkStaffCanActAt(bl.createdByStaffKey, bl.academyKey, createdAt, `${p}.createdByStaffKey`, { requireManagement: true });
    return {
      id: idOf(bl.key),
      ...bl,
      academyId: academy?.id ?? null,
      createdById: actor?.id ?? null,
      createdAt,
      expiresAt,
    };
  });

  const resolvedStudentPreferences = d2.studentPreferences.map((sp, i) => {
    const student = requireStudent(sp.studentKey, `$.domains.studentAndParentAccess.studentPreferences[${i}].studentKey`);
    return { ...sp, studentId: student?.id ?? null };
  });

  // Domain 3: Announcements and notifications
  const d3 = fixture.domains.announcementsAndNotifications;
  const instructorScopesByStaff = new Map();
  const resolvedInstructorScopes = d3.instructorScopes.map((sc, i) => {
    const p = `$.domains.announcementsAndNotifications.instructorScopes[${i}]`;
    const academy = requireAcademy(sc.academyKey, `${p}.academyKey`);
    const instructor = requireStaff(sc.instructorStaffKey, `${p}.instructorStaffKey`);
    if (instructor && instructor.role !== "instructor") {
      fail(`${p}.instructorStaffKey`, "not_instructor", `${sc.instructorStaffKey} is ${instructor.role}, expected instructor`);
    }
    const assignedBy = checkStaffCanActAt(sc.assignedByStaffKey, sc.academyKey, horizon.referenceCutoffAt, `${p}.assignedByStaffKey`, { requireManagement: true });
    const scopedGroups = new Set();
    const scopedLevels = new Set();
    const resolvedItems = sc.items.map((it, j) => {
      if (it.kind === "group") {
        const g = refs.groupsByKey.get(it.targetKey);
        if (!g) fail(`${p}.items[${j}].targetKey`, "unknown_group", `unknown group "${it.targetKey}"`);
        scopedGroups.add(it.targetKey);
        return { ...it, id: g?.id ?? null };
      }
      scopedLevels.add(it.targetKey);
      return { ...it, id: it.targetKey };
    });
    instructorScopesByStaff.set(sc.instructorStaffKey, { academyKey: sc.academyKey, groups: scopedGroups, levels: scopedLevels });
    return {
      id: idOf(`scope:${sc.academyKey}:${sc.instructorStaffKey}`),
      ...sc,
      academyId: academy?.id ?? null,
      instructorId: instructor?.id ?? null,
      assignedById: assignedBy?.id ?? null,
      items: resolvedItems,
    };
  });

  const announcementsByKey = new Map();
  const resolvedAnnouncements = d3.announcements.map((a, i) => {
    const p = `$.domains.announcementsAndNotifications.announcements[${i}]`;
    const academy = requireAcademy(a.academyKey, `${p}.academyKey`);
    const publishedAt = resolveTimeSpec(a.publishedAt, horizon.referenceDate);
    const scheduledFor = resolveTimeSpec(a.scheduledFor, horizon.referenceDate);
    const correctedAt = resolveTimeSpec(a.correctedAt, horizon.referenceDate);
    const withdrawnAt = resolveTimeSpec(a.withdrawnAt, horizon.referenceDate);

    if (a.state === "draft") {
      if (publishedAt || scheduledFor || correctedAt || withdrawnAt) {
        fail(p, "invalid_draft_timestamps", "draft announcement must not set publishedAt, scheduledFor, correctedAt, or withdrawnAt");
      }
    } else if (a.state === "scheduled") {
      if (!scheduledFor || publishedAt || withdrawnAt) {
        fail(p, "invalid_scheduled_timestamps", "scheduled announcement requires scheduledFor and no publishedAt/withdrawnAt");
      } else {
        checkFutureOrOpen(scheduledFor, `${p}.scheduledFor`);
      }
    } else if (a.state === "published") {
      if (!publishedAt || scheduledFor || withdrawnAt) {
        fail(p, "invalid_published_timestamps", "published announcement requires publishedAt and no scheduledFor/withdrawnAt");
      } else {
        checkHistorical(publishedAt, `${p}.publishedAt`);
      }
      if (correctedAt) {
        checkHistorical(correctedAt, `${p}.correctedAt`);
        if (publishedAt && Date.parse(correctedAt) < Date.parse(publishedAt)) {
          fail(`${p}.correctedAt`, "corrected_before_publish", "correctedAt must be on or after publishedAt");
        }
      }
    } else if (a.state === "withdrawn") {
      if (!publishedAt || !withdrawnAt) {
        fail(p, "invalid_withdrawn_timestamps", "withdrawn announcement requires both publishedAt and withdrawnAt");
      } else {
        checkHistorical(publishedAt, `${p}.publishedAt`);
        checkHistorical(withdrawnAt, `${p}.withdrawnAt`);
        if (Date.parse(withdrawnAt) < Date.parse(publishedAt)) {
          fail(`${p}.withdrawnAt`, "withdrawn_before_publish", "withdrawnAt must follow publishedAt");
        }
      }
    }

    const actorTime = publishedAt ?? (a.state === "draft" ? iso(refCutoffMs - HOUR_MS) : iso(refCutoffMs - HOUR_MS));
    const author = checkStaffCanActAt(a.authorStaffKey, a.academyKey, actorTime, `${p}.authorStaffKey`);

    // Enforce instructor publishing scope & role boundaries (RLS parity!)
    if (author && author.role === "instructor") {
      if (a.mode === "staff") {
        fail(`${p}.mode`, "rls_forbidden", "instructors cannot author staff-only announcements");
      }
      const scope = instructorScopesByStaff.get(a.authorStaffKey);
      if (!scope || scope.academyKey !== a.academyKey || (scope.groups.size === 0 && scope.levels.size === 0)) {
        fail(`${p}.authorStaffKey`, "rls_instructor_out_of_scope", `instructor ${a.authorStaffKey} has no publishing scope in ${a.academyKey}`);
      } else {
        for (const [ti, target] of a.targets.entries()) {
          const allowed = (target.kind === "group" && scope.groups.has(target.targetKey))
            || (target.kind === "level" && scope.levels.has(target.targetKey));
          if (!allowed) {
            fail(`${p}.targets[${ti}]`, "rls_instructor_out_of_scope", `instructor ${a.authorStaffKey} cannot target ${target.kind}:${target.targetKey}`);
          }
        }
      }
    }

    const resolvedTargets = a.targets.map((t, j) => {
      const tp = `${p}.targets[${j}]`;
      if (t.kind === "academy" || t.kind === "staff") return { kind: t.kind, targetKey: null, id: null };
      if (t.kind === "level") return { kind: "level", targetKey: t.targetKey, id: t.targetKey };
      if (t.kind === "group") {
        const g = refs.groupsByKey.get(t.targetKey);
        if (!g) fail(`${tp}.targetKey`, "unknown_group", `unknown group "${t.targetKey}"`);
        return { kind: "group", targetKey: t.targetKey, id: g?.id ?? null, label: g?.name ?? t.targetKey };
      }
      if (t.kind === "student") {
        const st = requireStudentInAcademy(t.targetKey, a.academyKey, `${tp}.targetKey`);
        return { kind: "student", targetKey: t.targetKey, id: st?.id ?? null };
      }
      if (t.kind === "session") {
        const se = refs.sessionsByKey.get(t.targetKey);
        if (!se) fail(`${tp}.targetKey`, "unknown_session", `unknown session "${t.targetKey}"`);
        return { kind: "session", targetKey: t.targetKey, id: se?.id ?? null };
      }
      if (t.kind === "assignment") {
        const asg = refs.assignmentsByKey.get(t.targetKey);
        if (!asg) fail(`${tp}.targetKey`, "unknown_assignment", `unknown assignment "${t.targetKey}"`);
        return { kind: "assignment", targetKey: t.targetKey, id: asg?.id ?? null };
      }
      const ex = refs.examsByKey.get(t.targetKey);
      if (!ex) fail(`${tp}.targetKey`, "unknown_exam", `unknown exam "${t.targetKey}"`);
      return { kind: "exam", targetKey: t.targetKey, id: ex?.id ?? null };
    });

    let resolvedLinked = null;
    if (a.linkedRecord) {
      const lr = a.linkedRecord;
      if (lr.kind === "session") {
        const se = refs.sessionsByKey.get(lr.targetKey);
        if (!se) fail(`${p}.linkedRecord.targetKey`, "unknown_session", `unknown session "${lr.targetKey}"`);
        resolvedLinked = { kind: "session", targetKey: lr.targetKey, id: se?.id ?? null, label: se ? `Session on ${cairoDate(se.startsAt)}` : lr.targetKey };
      } else if (lr.kind === "assignment") {
        const asg = refs.assignmentsByKey.get(lr.targetKey);
        if (!asg) fail(`${p}.linkedRecord.targetKey`, "unknown_assignment", `unknown assignment "${lr.targetKey}"`);
        resolvedLinked = { kind: "assignment", targetKey: lr.targetKey, id: asg?.id ?? null, label: asg?.title ?? lr.targetKey };
      } else if (lr.kind === "exam") {
        const ex = refs.examsByKey.get(lr.targetKey);
        if (!ex) fail(`${p}.linkedRecord.targetKey`, "unknown_exam", `unknown exam "${lr.targetKey}"`);
        resolvedLinked = { kind: "exam", targetKey: lr.targetKey, id: ex?.id ?? null, label: ex?.title ?? lr.targetKey };
      } else {
        const ls = refs.lessonsByKey.get(lr.targetKey);
        if (!ls) fail(`${p}.linkedRecord.targetKey`, "unknown_lesson", `unknown lesson "${lr.targetKey}"`);
        resolvedLinked = { kind: "content_lesson", targetKey: lr.targetKey, id: ls?.id ?? null, label: ls?.title ?? lr.targetKey };
      }
    }

    const resolvedActivity = a.activity.map((act, j) => {
      const ap = `${p}.activity[${j}]`;
      if (a.state !== "published") fail(ap, "activity_on_non_published", "only published announcements can have recipient activity");
      if (act.kind === "staff") {
        const stf = requireStaff(act.recipientKey, `${ap}.recipientKey`);
        return { ...act, recipientId: stf?.id ?? null };
      }
      const st = requireStudentInAcademy(act.recipientKey, a.academyKey, `${ap}.recipientKey`);
      return { ...act, recipientId: st?.id ?? null };
    });

    const compiledAnnouncement = {
      id: idOf(a.key),
      ...a,
      academyId: academy?.id ?? null,
      authorId: author?.id ?? null,
      authorRole: author?.role ?? null,
      targets: resolvedTargets,
      linkedRecord: resolvedLinked,
      publishedAt,
      scheduledFor,
      correctedAt,
      withdrawnAt,
      activity: resolvedActivity,
      externalDeliverySuppressed: true,
    };
    announcementsByKey.set(a.key, compiledAnnouncement);

    textSlots.push({
      slotKey: a.textSlotKey,
      kind: "announcement_body",
      expectsCorrection: Boolean(correctedAt),
      chronology: {
        occurredAt: publishedAt,
        occurredOn: publishedAt ? cairoDate(publishedAt) : null,
        scheduledFor,
        scheduledOn: scheduledFor ? cairoDate(scheduledFor) : null,
        correctedAt,
        correctedOn: correctedAt ? cairoDate(correctedAt) : null,
        withdrawnAt,
        effectiveDate: horizon.referenceDate,
        historyThroughDate: horizon.historyThroughDate,
      },
      context: {
        academyKey: a.academyKey,
        academySubject: academy?.subject ?? "Programming",
        authorRole: author?.role ?? "owner",
        mode: a.mode,
        delivery: a.delivery,
        state: a.state,
        targets: resolvedTargets.map((t) => `${t.kind}${t.targetKey ? `:${t.targetKey}` : ""}`),
        linkedRecordLabel: resolvedLinked?.label ?? null,
        topicHint: a.topicHint,
      },
    });
    return compiledAnnouncement;
  });

  const resolvedNotifications = d3.notifications.map((n, i) => {
    const p = `$.domains.announcementsAndNotifications.notifications[${i}]`;
    const academy = requireAcademy(n.academyKey, `${p}.academyKey`);
    const createdAt = resolveTimeSpec(n.createdAt, horizon.referenceDate);
    checkHistorical(createdAt, `${p}.createdAt`);
    const recipient = n.recipientKind === "staff"
      ? requireStaff(n.recipientKey, `${p}.recipientKey`)
      : requireStudentInAcademy(n.recipientKey, n.academyKey, `${p}.recipientKey`);
    if (n.sourceKind === "announcement") {
      const ann = announcementsByKey.get(n.sourceKey);
      if (!ann) fail(`${p}.sourceKey`, "unknown_announcement", `unknown announcement "${n.sourceKey}"`);
      else if (ann.academyKey !== n.academyKey) fail(`${p}.sourceKey`, "cross_academy_notification", "notification cannot reference another academy's announcement");
    }
    return {
      id: idOf(n.key),
      ...n,
      academyId: academy?.id ?? null,
      recipientId: recipient?.id ?? null,
      createdAt,
    };
  });

  // Domain 4: Concerns and messaging
  const d4 = fixture.domains.concernsAndMessaging;
  const resolveConcernRecord = (rec, concernAcademyKey, path) => {
    if (rec.academyKey !== concernAcademyKey) {
      fail(`${path}.academyKey`, "cross_academy_record_link", `record in ${rec.academyKey} cannot be linked inside concern of ${concernAcademyKey}`);
      return { ...rec, id: null, label: null };
    }
    if (rec.kind === "student") {
      const st = requireStudentInAcademy(rec.targetKey, concernAcademyKey, `${path}.targetKey`);
      return { ...rec, id: st?.id ?? null, label: `Student ${rec.targetKey}` };
    }
    if (rec.kind === "group") {
      const g = refs.groupsByKey.get(rec.targetKey);
      if (!g) fail(`${path}.targetKey`, "unknown_group", `unknown group "${rec.targetKey}"`);
      return { ...rec, id: g?.id ?? null, label: g?.name ?? rec.targetKey };
    }
    if (rec.kind === "session") {
      const se = refs.sessionsByKey.get(rec.targetKey);
      if (!se) fail(`${path}.targetKey`, "unknown_session", `unknown session "${rec.targetKey}"`);
      return { ...rec, id: se?.id ?? null, label: se ? `Session (${cairoDate(se.startsAt)})` : rec.targetKey };
    }
    if (rec.kind === "assessment") {
      const asg = refs.assignmentsByKey.get(rec.targetKey) ?? refs.examsByKey.get(rec.targetKey);
      if (!asg) fail(`${path}.targetKey`, "unknown_assessment", `unknown assessment "${rec.targetKey}"`);
      return { ...rec, id: asg?.id ?? null, label: asg?.title ?? rec.targetKey };
    }
    if (rec.kind === "content_lesson") {
      const ls = refs.lessonsByKey.get(rec.targetKey);
      if (!ls) fail(`${path}.targetKey`, "unknown_lesson", `unknown lesson "${rec.targetKey}"`);
      return { ...rec, id: ls?.id ?? null, label: ls?.title ?? rec.targetKey };
    }
    const sc = scenario.schedules.find((item) => item.key === rec.targetKey);
    if (!sc) fail(`${path}.targetKey`, "unknown_schedule", `unknown schedule "${rec.targetKey}"`);
    return { ...rec, id: sc?.id ?? null, label: sc?.title ?? rec.targetKey };
  };

  const resolvedConcerns = d4.concerns.map((con, i) => {
    const p = `$.domains.concernsAndMessaging.concerns[${i}]`;
    const academy = requireAcademy(con.academyKey, `${p}.academyKey`);
    const createdAt = resolveTimeSpec(con.createdAt, horizon.referenceDate);
    checkHistorical(createdAt, `${p}.createdAt`);
    const creator = checkStaffCanActAt(con.createdByStaffKey, con.academyKey, createdAt, `${p}.createdByStaffKey`, {
      requireManagement: con.kind === "formal" && con.linkedRecords.length > 0,
    });
    const participantSet = new Set(con.participantStaffKeys);
    if (participantSet.size !== con.participantStaffKeys.length) {
      fail(`${p}.participantStaffKeys`, "duplicate_participant", "concern participants must be distinct");
    }
    if (!participantSet.has(con.createdByStaffKey)) {
      fail(`${p}.participantStaffKeys`, "creator_not_participant", "concern creator must be in participantStaffKeys");
    }
    if (con.kind === "direct" && participantSet.size !== 2) {
      fail(`${p}.participantStaffKeys`, "invalid_direct_participants", "direct concern must have exactly 2 participants");
    }
    if (con.kind !== "formal" && con.linkedRecords.length > 0) {
      fail(`${p}.linkedRecords`, "non_formal_concern_links", "only formal concerns may hold linked concern records");
    }
    const participants = con.participantStaffKeys.map((sk, j) => {
      const stf = requireStaff(sk, `${p}.participantStaffKeys[${j}]`);
      return { staffKey: sk, staffId: stf?.id ?? null, role: stf?.role ?? null, muted: con.mutedStaffKeys.includes(sk) };
    });
    for (const mutedKey of con.mutedStaffKeys) {
      if (!participantSet.has(mutedKey)) fail(`${p}.mutedStaffKeys`, "muted_non_participant", `${mutedKey} is not a participant`);
    }
    const linkedRecords = con.linkedRecords.map((lr, j) => resolveConcernRecord(lr, con.academyKey, `${p}.linkedRecords[${j}]`));

    let prevSentMs = Date.parse(createdAt);
    const priorSummaries = [];
    const messages = con.messages.map((m, j) => {
      const mp = `${p}.messages[${j}]`;
      if (m.seq !== j + 1) fail(`${mp}.seq`, "non_sequential_message", `expected seq ${j + 1}, got ${m.seq}`);
      if (!participantSet.has(m.senderStaffKey)) {
        fail(`${mp}.senderStaffKey`, "non_participant_sender", `sender ${m.senderStaffKey} is not a participant in ${con.key}`);
      }
      const sentAt = resolveTimeSpec(m.sentAt, horizon.referenceDate);
      checkHistorical(sentAt, `${mp}.sentAt`);
      const sentMs = Date.parse(sentAt);
      if (sentMs < prevSentMs) fail(`${mp}.sentAt`, "non_monotonic_message", "concern messages must be in chronological order");
      prevSentMs = sentMs;
      const sender = checkStaffCanActAt(m.senderStaffKey, con.academyKey, sentAt, `${mp}.senderStaffKey`);
      const attachedRecords = m.attachedRecords.map((ar, k) => resolveConcernRecord(ar, con.academyKey, `${mp}.attachedRecords[${k}]`));
      const reactions = m.reactions.map((r, k) => {
        if (!participantSet.has(r.staffKey)) fail(`${mp}.reactions[${k}].staffKey`, "non_participant_reaction", `${r.staffKey} is not a participant`);
        const stf = requireStaff(r.staffKey, `${mp}.reactions[${k}].staffKey`);
        return { ...r, staffId: stf?.id ?? null };
      });

      const slot = {
        slotKey: m.textSlotKey,
        kind: "concern_message",
        expectsCorrection: false,
        chronology: {
          seq: m.seq,
          totalMessages: con.messages.length,
          occurredAt: sentAt,
          occurredOn: cairoDate(sentAt),
          effectiveDate: horizon.referenceDate,
          historyThroughDate: horizon.historyThroughDate,
        },
        context: {
          academyKey: con.academyKey,
          academySubject: academy?.subject ?? "Programming",
          concernKind: con.kind,
          concernTitle: con.title,
          concernState: con.state,
          senderRole: sender?.role ?? "instructor",
          participantRoles: participants.map((pt) => pt.role).filter(Boolean),
          linkedRecordLabels: linkedRecords.map((lr) => lr.label).filter(Boolean),
          attachedRecordLabels: attachedRecords.map((ar) => ar.label).filter(Boolean),
          priorMessages: [...priorSummaries],
          topicHint: m.topicHint,
        },
      };
      textSlots.push(slot);
      priorSummaries.push({
        seq: m.seq,
        senderRole: sender?.role ?? "instructor",
        occurredOn: cairoDate(sentAt),
        topicHint: m.topicHint,
      });

      return {
        id: idOf(m.key),
        ...m,
        senderId: sender?.id ?? null,
        senderRole: sender?.role ?? null,
        sentAt,
        attachedRecords,
        reactions,
      };
    });

    return {
      id: idOf(con.key),
      ...con,
      academyId: academy?.id ?? null,
      createdById: creator?.id ?? null,
      createdAt,
      participants,
      linkedRecords,
      messages,
    };
  });

  // Domain 5: Question bank and online exams
  const d5 = fixture.domains.questionBankAndOnlineExams;
  const qbLabelsByKey = new Map();
  const resolvedQbLabels = d5.labels.map((l, i) => {
    const p = `$.domains.questionBankAndOnlineExams.labels[${i}]`;
    const academy = requireAcademy(l.academyKey, `${p}.academyKey`);
    const entry = { id: idOf(l.key), ...l, domain: "questions", academyId: academy?.id ?? null };
    qbLabelsByKey.set(l.key, entry);
    return entry;
  });

  const qbCollectionsByKey = new Map();
  const resolvedQbCollections = d5.collections.map((col, i) => {
    const p = `$.domains.questionBankAndOnlineExams.collections[${i}]`;
    const academy = requireAcademy(col.academyKey, `${p}.academyKey`);
    const actor = checkStaffCanActAt(col.createdByStaffKey, col.academyKey, horizon.referenceCutoffAt, `${p}.createdByStaffKey`, { requireManagement: true });
    if (col.kind === "source_section" && col.lastPage < col.firstPage) {
      fail(`${p}.lastPage`, "invalid_page_range", "lastPage must be >= firstPage");
    }
    const entry = {
      id: idOf(col.key),
      ...col,
      academyId: academy?.id ?? null,
      createdById: actor?.id ?? null,
    };
    qbCollectionsByKey.set(col.key, entry);
    return entry;
  });
  for (const [i, col] of resolvedQbCollections.entries()) {
    if (col.parentKey) {
      const parent = qbCollectionsByKey.get(col.parentKey);
      if (!parent || parent.kind !== "source_document") {
        fail(`$.domains.questionBankAndOnlineExams.collections[${i}].parentKey`, "invalid_parent_collection", "source_section parent must be a source_document");
      } else if (parent.academyKey !== col.academyKey) {
        fail(`$.domains.questionBankAndOnlineExams.collections[${i}].parentKey`, "cross_academy_collection", "parent collection must belong to the same academy");
      }
      col.parentId = parent?.id ?? null;
    } else {
      col.parentId = null;
    }
  }

  const qbQuestionsByKey = new Map();
  const resolvedQbQuestions = d5.questions.map((q, i) => {
    const p = `$.domains.questionBankAndOnlineExams.questions[${i}]`;
    const academy = requireAcademy(q.academyKey, `${p}.academyKey`);
    const actor = checkStaffCanActAt(q.createdByStaffKey, q.academyKey, horizon.referenceCutoffAt, `${p}.createdByStaffKey`, { requireManagement: true });
    const lesson = q.lessonKey ? refs.lessonsByKey.get(q.lessonKey) : null;
    if (q.lessonKey && !lesson) fail(`${p}.lessonKey`, "unknown_lesson", `unknown lesson "${q.lessonKey}"`);
    if (q.kind === "multiple_choice") {
      const idx = "ABCDEF".indexOf(q.correctChoice);
      if (idx < 0 || idx >= q.choices.length) fail(`${p}.correctChoice`, "invalid_correct_choice", "correctChoice out of choices range");
    }
    const collectionIds = q.collectionKeys.map((ck, j) => {
      const col = qbCollectionsByKey.get(ck);
      if (!col) fail(`${p}.collectionKeys[${j}]`, "unknown_collection", `unknown collection "${ck}"`);
      else if (col.academyKey !== q.academyKey) fail(`${p}.collectionKeys[${j}]`, "cross_academy_collection", "collection belongs to another academy");
      return col?.id ?? null;
    });
    const labelIds = q.labelKeys.map((lk, j) => {
      const lbl = qbLabelsByKey.get(lk);
      if (!lbl) fail(`${p}.labelKeys[${j}]`, "unknown_label", `unknown label "${lk}"`);
      else if (lbl.academyKey !== q.academyKey) fail(`${p}.labelKeys[${j}]`, "cross_academy_label", "label belongs to another academy");
      return lbl?.id ?? null;
    });
    const linkedExam = q.linkedExamKey ? refs.examsByKey.get(q.linkedExamKey) : null;
    if (q.linkedExamKey && !linkedExam) fail(`${p}.linkedExamKey`, "unknown_exam", `unknown exam "${q.linkedExamKey}"`);
    const entry = {
      id: idOf(q.key),
      ...q,
      academyId: academy?.id ?? null,
      lessonId: lesson?.id ?? null,
      collectionIds,
      labelIds,
      linkedExamId: linkedExam?.id ?? null,
      createdById: actor?.id ?? null,
    };
    qbQuestionsByKey.set(q.key, entry);
    return entry;
  });

  const resolvedOnlineExams = d5.onlineExams.map((ex, i) => {
    const p = `$.domains.questionBankAndOnlineExams.onlineExams[${i}]`;
    const academy = requireAcademy(ex.academyKey, `${p}.academyKey`);
    const opensAt = resolveTimeSpec(ex.opensAt, horizon.referenceDate);
    const scheduledClosesAt = iso(Date.parse(opensAt) + ex.durationMinutes * MIN_MS);
    const closesAt = iso(Date.parse(scheduledClosesAt) + 2 * MIN_MS);
    checkInYear(opensAt, `${p}.opensAt`);
    checkInYear(closesAt, `${p}.durationMinutes`);
    if (ex.mode === "open") {
      if (!(Date.parse(opensAt) < refCutoffMs && Date.parse(closesAt) > refCutoffMs)) {
        fail(p, "open_exam_window_invalid", `open exam must span horizon ${horizon.referenceDate}`);
      }
      if (ex.attempts.length > 0) fail(`${p}.attempts`, "open_exam_has_attempts", "open exam for manual testing must have no seeded attempts");
    } else if (ex.mode === "upcoming") {
      checkFutureOrOpen(opensAt, `${p}.opensAt`);
      if (ex.attempts.length > 0) fail(`${p}.attempts`, "upcoming_exam_has_attempts", "upcoming exam must have no seeded attempts");
    } else {
      checkHistorical(closesAt, `${p}.durationMinutes`);
    }
    const questions = ex.questionKeys.map((qk, j) => {
      const q = qbQuestionsByKey.get(qk);
      if (!q) fail(`${p}.questionKeys[${j}]`, "unknown_question", `unknown question "${qk}"`);
      else if (q.academyKey !== ex.academyKey) fail(`${p}.questionKeys[${j}]`, "cross_academy_question", "question belongs to another academy");
      return q?.id ?? null;
    });
    const attempts = ex.attempts.map((at, j) => {
      const ap = `${p}.attempts[${j}]`;
      const st = requireStudentInAcademy(at.studentKey, ex.academyKey, `${ap}.studentKey`);
      checkAfterEnrollment(at.studentKey, opensAt, `${ap}.studentKey`);
      const grader = at.gradedByStaffKey ? checkStaffCanActAt(at.gradedByStaffKey, ex.academyKey, closesAt, `${ap}.gradedByStaffKey`) : null;
      return {
        id: idOf(at.key),
        ...at,
        studentId: st?.id ?? null,
        gradedById: grader?.id ?? null,
      };
    });
    return {
      id: idOf(ex.key),
      ...ex,
      academyId: academy?.id ?? null,
      opensAt,
      scheduledClosesAt,
      closesAt,
      questionIds: questions,
      attempts,
    };
  });

  // Domain 6: Payments and entitlements (coupons + grant chains)
  const d6 = fixture.domains.paymentsAndEntitlements;
  const couponTypesByKey = new Map();
  const resolvedCouponTypes = d6.couponTypes.map((ct, i) => {
    const p = `$.domains.paymentsAndEntitlements.couponTypes[${i}]`;
    const academy = requireAcademy(ct.academyKey, `${p}.academyKey`);
    const actor = checkStaffCanActAt(ct.createdByStaffKey, ct.academyKey, horizon.referenceCutoffAt, `${p}.createdByStaffKey`, { requireManagement: true });
    const entry = { id: idOf(ct.key), ...ct, academyId: academy?.id ?? null, createdById: actor?.id ?? null };
    couponTypesByKey.set(ct.key, entry);
    return entry;
  });

  const couponBatchesByKey = new Map();
  const resolvedCouponBatches = d6.couponBatches.map((cb, i) => {
    const p = `$.domains.paymentsAndEntitlements.couponBatches[${i}]`;
    const academy = requireAcademy(cb.academyKey, `${p}.academyKey`);
    const type = couponTypesByKey.get(cb.typeKey);
    if (!type) fail(`${p}.typeKey`, "unknown_coupon_type", `unknown coupon type "${cb.typeKey}"`);
    else if (type.academyKey !== cb.academyKey) fail(`${p}.typeKey`, "cross_academy_coupon_type", "coupon type belongs to another academy");
    const createdAt = resolveTimeSpec(cb.createdAt, horizon.referenceDate);
    checkHistorical(createdAt, `${p}.createdAt`);
    const actor = checkStaffCanActAt(cb.createdByStaffKey, cb.academyKey, createdAt, `${p}.createdByStaffKey`, { requireManagement: true });
    const entry = { id: idOf(cb.key), ...cb, academyId: academy?.id ?? null, typeId: type?.id ?? null, createdById: actor?.id ?? null, createdAt };
    couponBatchesByKey.set(cb.key, entry);
    return entry;
  });

  const couponsByKey = new Map();
  const couponCodes = new Set();
  const resolvedCoupons = d6.coupons.map((cp, i) => {
    const p = `$.domains.paymentsAndEntitlements.coupons[${i}]`;
    const academy = requireAcademy(cp.academyKey, `${p}.academyKey`);
    const batch = couponBatchesByKey.get(cp.batchKey);
    if (!batch) fail(`${p}.batchKey`, "unknown_coupon_batch", `unknown coupon batch "${cp.batchKey}"`);
    else if (batch.academyKey !== cp.academyKey) fail(`${p}.batchKey`, "cross_academy_coupon_batch", "coupon batch belongs to another academy");
    const scopedCode = `${cp.academyKey}:${cp.code}`;
    if (couponCodes.has(scopedCode)) fail(`${p}.code`, "duplicate_coupon_code", `duplicate coupon code "${cp.code}"`);
    couponCodes.add(scopedCode);
    let revokedAt = null;
    let revokedBy = null;
    if (cp.state === "revoked") {
      if (!cp.revokedAt || !cp.revokedByStaffKey) fail(p, "incomplete_coupon_revocation", "revoked coupon needs revokedAt and revokedByStaffKey");
      else {
        revokedAt = resolveTimeSpec(cp.revokedAt, horizon.referenceDate);
        checkHistorical(revokedAt, `${p}.revokedAt`);
        if (batch && Date.parse(revokedAt) < Date.parse(batch.createdAt)) fail(`${p}.revokedAt`, "revoked_before_batch", "revokedAt must follow batch creation");
        revokedBy = checkStaffCanActAt(cp.revokedByStaffKey, cp.academyKey, revokedAt, `${p}.revokedByStaffKey`, { requireManagement: true });
      }
    } else if (cp.revokedAt || cp.revokedByStaffKey) {
      fail(p, "unexpected_coupon_revocation", "non-revoked coupon must not set revocation fields");
    }
    const entry = {
      id: idOf(cp.key),
      ...cp,
      academyId: academy?.id ?? null,
      batchId: batch?.id ?? null,
      typeId: batch?.typeId ?? null,
      revokedAt,
      revokedById: revokedBy?.id ?? null,
    };
    couponsByKey.set(cp.key, entry);
    return entry;
  });

  const redeemedCoupons = new Set();
  const resolvedRedemptions = d6.redemptions.map((rd, i) => {
    const p = `$.domains.paymentsAndEntitlements.redemptions[${i}]`;
    const academy = requireAcademy(rd.academyKey, `${p}.academyKey`);
    const coupon = couponsByKey.get(rd.couponKey);
    if (!coupon) fail(`${p}.couponKey`, "unknown_coupon", `unknown coupon "${rd.couponKey}"`);
    else {
      if (coupon.academyKey !== rd.academyKey) fail(`${p}.couponKey`, "cross_academy_coupon", "coupon belongs to another academy");
      if (coupon.state !== "redeemed") fail(`${p}.couponKey`, "coupon_not_redeemed", `coupon ${rd.couponKey} state is "${coupon.state}", expected "redeemed"`);
      if (redeemedCoupons.has(rd.couponKey)) fail(`${p}.couponKey`, "duplicate_coupon_redemption", "coupon cannot be redeemed twice");
      redeemedCoupons.add(rd.couponKey);
    }
    const student = requireStudentInAcademy(rd.studentKey, rd.academyKey, `${p}.studentKey`);
    const lesson = refs.lessonsByKey.get(rd.lessonKey);
    if (!lesson) fail(`${p}.lessonKey`, "unknown_lesson", `unknown lesson "${rd.lessonKey}"`);
    const redeemedAt = resolveTimeSpec(rd.redeemedAt, horizon.referenceDate);
    checkHistorical(redeemedAt, `${p}.redeemedAt`);
    checkAfterEnrollment(rd.studentKey, redeemedAt, `${p}.redeemedAt`);
    const grantExpiresAt = iso(Date.parse(redeemedAt) + rd.grantDurationDays * DAY_MS);
    checkInYear(grantExpiresAt, `${p}.grantDurationDays`);
    return {
      id: idOf(rd.key),
      grantId: idOf(`${rd.key}:grant`),
      ...rd,
      academyId: academy?.id ?? null,
      couponId: coupon?.id ?? null,
      studentId: student?.id ?? null,
      lessonId: lesson?.id ?? null,
      redeemedAt,
      grantExpiresAt,
    };
  });

  const resolvedEntitlementChains = d6.entitlementChains.map((ch, i) => {
    const p = `$.domains.paymentsAndEntitlements.entitlementChains[${i}]`;
    const academy = requireAcademy(ch.academyKey, `${p}.academyKey`);
    const student = requireStudentInAcademy(ch.studentKey, ch.academyKey, `${p}.studentKey`);
    const lesson = refs.lessonsByKey.get(ch.lessonKey);
    if (!lesson) fail(`${p}.lessonKey`, "unknown_lesson", `unknown lesson "${ch.lessonKey}"`);
    let prevStartMs = 0;
    const steps = ch.steps.map((st, j) => {
      const sp = `${p}.steps[${j}]`;
      const startsAt = resolveTimeSpec(st.startsAt, horizon.referenceDate);
      checkHistorical(startsAt, `${sp}.startsAt`);
      checkAfterEnrollment(ch.studentKey, startsAt, `${sp}.startsAt`);
      if (j > 0 && Date.parse(startsAt) < prevStartMs) fail(`${sp}.startsAt`, "non_monotonic_chain", "chain step startsAt must be non-decreasing");
      prevStartMs = Date.parse(startsAt);
      const actor = checkStaffCanActAt(st.actorStaffKey, ch.academyKey, startsAt, `${sp}.actorStaffKey`, { requireManagement: true });
      const expiresAt = iso(Date.parse(startsAt) + st.durationDays * DAY_MS);
      checkInYear(expiresAt, `${sp}.durationDays`);
      const revokedAt = st.revokedAt ? resolveTimeSpec(st.revokedAt, horizon.referenceDate) : null;
      if (revokedAt) checkHistorical(revokedAt, `${sp}.revokedAt`);
      return {
        id: idOf(st.grantKey),
        previousGrantId: j > 0 ? idOf(ch.steps[j - 1].grantKey) : null,
        ...st,
        actorStaffId: actor?.id ?? null,
        startsAt,
        expiresAt,
        revokedAt,
      };
    });
    return {
      id: idOf(ch.key),
      ...ch,
      academyId: academy?.id ?? null,
      studentId: student?.id ?? null,
      lessonId: lesson?.id ?? null,
      steps,
    };
  });

  // Domain 7: Lifecycle edge cases
  const d7 = fixture.domains.lifecycleEdgeCases;
  const lateStudent = requireStudent(d7.lateJoinerPolicy.studentKey, "$.domains.lifecycleEdgeCases.lateJoinerPolicy.studentKey");
  if (lateStudent) {
    const lp = refs.placementByStudentId.get(lateStudent.id);
    if (lp && Date.parse(lp.enrolledAt) <= yearStartMs) {
      fail("$.domains.lifecycleEdgeCases.lateJoinerPolicy.studentKey", "not_late_joiner", `${d7.lateJoinerPolicy.studentKey} enrolled at academic year start`);
    }
  }

  const suspensionRevsByStudent = new Map();
  const resolvedSuspensions = d7.suspensionEvents.map((ev, i) => {
    const p = `$.domains.lifecycleEdgeCases.suspensionEvents[${i}]`;
    const academy = requireAcademy(ev.academyKey, `${p}.academyKey`);
    const student = requireStudentInAcademy(ev.studentKey, ev.academyKey, `${p}.studentKey`);
    const occurredAt = resolveTimeSpec(ev.occurredAt, horizon.referenceDate);
    checkHistorical(occurredAt, `${p}.occurredAt`);
    checkAfterEnrollment(ev.studentKey, occurredAt, `${p}.occurredAt`);
    const actor = checkStaffCanActAt(ev.actorStaffKey, ev.academyKey, occurredAt, `${p}.actorStaffKey`, { requireManagement: true });
    const prev = suspensionRevsByStudent.get(`${ev.academyKey}:${ev.studentKey}`) ?? { rev: 0, ms: 0 };
    if (ev.revision !== prev.rev + 1) fail(`${p}.revision`, "non_sequential_revision", `expected revision ${prev.rev + 1}, got ${ev.revision}`);
    if (Date.parse(occurredAt) < prev.ms) fail(`${p}.occurredAt`, "non_monotonic_suspension", "suspension events must be chronological");
    suspensionRevsByStudent.set(`${ev.academyKey}:${ev.studentKey}`, { rev: ev.revision, ms: Date.parse(occurredAt) });
    return {
      id: idOf(ev.key),
      ...ev,
      academyId: academy?.id ?? null,
      studentId: student?.id ?? null,
      actorStaffId: actor?.id ?? null,
      occurredAt,
    };
  });

  const resolvedArchivedStudents = d7.archivedStudents.map((ar, i) => {
    const p = `$.domains.lifecycleEdgeCases.archivedStudents[${i}]`;
    const academy = requireAcademy(ar.academyKey, `${p}.academyKey`);
    const student = requireStudentInAcademy(ar.studentKey, ar.academyKey, `${p}.studentKey`);
    const archivedAt = resolveTimeSpec(ar.archivedAt, horizon.referenceDate);
    checkHistorical(archivedAt, `${p}.archivedAt`);
    checkAfterEnrollment(ar.studentKey, archivedAt, `${p}.archivedAt`);
    const actor = checkStaffCanActAt(ar.archivedByStaffKey, ar.academyKey, archivedAt, `${p}.archivedByStaffKey`, { requireManagement: true });
    return { id: idOf(ar.key), ...ar, academyId: academy?.id ?? null, studentId: student?.id ?? null, archivedById: actor?.id ?? null, archivedAt };
  });

  const resolvedResultCorrections = d7.resultCorrections.map((rc, i) => {
    const p = `$.domains.lifecycleEdgeCases.resultCorrections[${i}]`;
    const academy = requireAcademy(rc.academyKey, `${p}.academyKey`);
    const student = requireStudentInAcademy(rc.studentKey, rc.academyKey, `${p}.studentKey`);
    const correctedAt = resolveTimeSpec(rc.correctedAt, horizon.referenceDate);
    checkHistorical(correctedAt, `${p}.correctedAt`);
    checkAfterEnrollment(rc.studentKey, correctedAt, `${p}.correctedAt`);
    const actor = checkStaffCanActAt(rc.correctedByStaffKey, rc.academyKey, correctedAt, `${p}.correctedByStaffKey`);
    return { id: idOf(rc.key), ...rc, academyId: academy?.id ?? null, studentId: student?.id ?? null, correctedById: actor?.id ?? null, correctedAt };
  });

  const resolvedAcademicNotes = d7.academicNotes.map((nt, i) => {
    const p = `$.domains.lifecycleEdgeCases.academicNotes[${i}]`;
    const academy = requireAcademy(nt.academyKey, `${p}.academyKey`);
    const student = requireStudentInAcademy(nt.studentKey, nt.academyKey, `${p}.studentKey`);
    const recordedAt = resolveTimeSpec(nt.recordedAt, horizon.referenceDate);
    checkHistorical(recordedAt, `${p}.recordedAt`);
    checkAfterEnrollment(nt.studentKey, recordedAt, `${p}.recordedAt`);
    const actor = checkStaffCanActAt(nt.authorStaffKey, nt.academyKey, recordedAt, `${p}.authorStaffKey`);
    const placement = student ? refs.placementByStudentId.get(student.id) : null;

    textSlots.push({
      slotKey: nt.textSlotKey,
      kind: "academic_note",
      expectsCorrection: false,
      chronology: {
        occurredAt: recordedAt,
        occurredOn: cairoDate(recordedAt),
        effectiveDate: horizon.referenceDate,
        historyThroughDate: horizon.historyThroughDate,
      },
      context: {
        academyKey: nt.academyKey,
        academySubject: academy?.subject ?? "Programming",
        authorRole: actor?.role ?? "instructor",
        studentKey: nt.studentKey,
        studentLevel: placement?.levelKey ?? "preparatory-3",
        participationType: placement?.mode === "online-only" ? "online_only" : "in_person",
        studentVisible: nt.studentVisible,
        parentVisible: nt.parentVisible,
        deleted: nt.deleted,
        topicHint: nt.topicHint,
      },
    });
    return { id: idOf(nt.key), ...nt, academyId: academy?.id ?? null, studentId: student?.id ?? null, authorId: actor?.id ?? null, recordedAt };
  });

  const resolvedAssignmentWorkOverrides = d7.assignmentWorkOverrides.map((ov, i) => {
    const p = `$.domains.lifecycleEdgeCases.assignmentWorkOverrides[${i}]`;
    const academy = requireAcademy(ov.academyKey, `${p}.academyKey`);
    const student = requireStudentInAcademy(ov.studentKey, ov.academyKey, `${p}.studentKey`);
    const occurredAt = resolveTimeSpec(ov.occurredAt, horizon.referenceDate);
    checkHistorical(occurredAt, `${p}.occurredAt`);
    checkAfterEnrollment(ov.studentKey, occurredAt, `${p}.occurredAt`);
    const actor = checkStaffCanActAt(ov.recordedByStaffKey, ov.academyKey, occurredAt, `${p}.recordedByStaffKey`);
    return { id: idOf(ov.key), ...ov, academyId: academy?.id ?? null, studentId: student?.id ?? null, recordedById: actor?.id ?? null, occurredAt };
  });

  // Remaining Domain 8 checks: invitations and workflow matrix verification
  const resolvedInvitations = d8.invitations.map((inv, i) => {
    const p = `$.domains.staffRolesAndWorkflows.invitations[${i}]`;
    const academy = requireAcademy(inv.academyKey, `${p}.academyKey`);
    const createdAt = resolveTimeSpec(inv.createdAt, horizon.referenceDate);
    checkHistorical(createdAt, `${p}.createdAt`);
    const expiresAt = iso(Date.parse(createdAt) + inv.expiresInDays * DAY_MS);
    checkInYear(expiresAt, `${p}.expiresInDays`);
    if (inv.status === "pending" && Date.parse(expiresAt) <= refCutoffMs) {
      fail(`${p}.expiresInDays`, "pending_invitation_expired", `pending invitation expires before horizon ${horizon.referenceDate}`);
    }
    const actor = checkStaffCanActAt(inv.createdByStaffKey, inv.academyKey, createdAt, `${p}.createdByStaffKey`, { requireManagement: true });
    return { id: idOf(inv.key), ...inv, academyId: academy?.id ?? null, createdById: actor?.id ?? null, createdAt, expiresAt };
  });

  const resolvedWorkflowChecks = d8.workflowChecks.map((wc, i) => {
    const p = `$.domains.staffRolesAndWorkflows.workflowChecks[${i}]`;
    const academy = requireAcademy(wc.academyKey, `${p}.academyKey`);
    const actor = requireStaff(wc.actorStaffKey, `${p}.actorStaffKey`);
    if (actor) {
      const scope = instructorScopesByStaff.get(wc.actorStaffKey)?.groups ?? new Set();
      const actualAllowed = expectedPermission(actor.role, wc.action, scope);
      if (actualAllowed !== wc.expectedAllowed) {
        fail(`${p}.expectedAllowed`, "workflow_permission_mismatch", `${wc.actorStaffKey} (${actor.role}) on ${wc.action}: expected ${actualAllowed}, fixture declared ${wc.expectedAllowed}`);
      }
    }
    return { id: idOf(wc.key), ...wc, academyId: academy?.id ?? null, actorStaffId: actor?.id ?? null, actorRole: actor?.role ?? null };
  });

  // Resolve contextual text payload (validated model/reviewed payload OR deterministic offline fallback)
  const resolvedTextPayload = textPayload ?? buildOfflineTextPayload({
    fixtureKey: fixture.fixtureKey,
    horizon,
    textSlots,
  });
  const textValidation = validateV9TextPayload(resolvedTextPayload, textSlots);
  if (!textValidation.valid) {
    for (const issue of textValidation.errors) {
      errors.push({ path: `textPayload:${issue.path}`, code: issue.code, message: issue.message });
    }
  } else if (resolvedTextPayload.fixtureKey !== fixture.fixtureKey) {
    fail("textPayload:$.fixtureKey", "fixture_key_mismatch", `text payload fixtureKey "${resolvedTextPayload.fixtureKey}" differs from "${fixture.fixtureKey}"`);
  }

  const textBySlotKey = new Map((resolvedTextPayload?.slots ?? []).map((slot) => [slot.slotKey, slot]));

  // Attach resolved contextual text onto announcements, concern messages, and notes (without mutating source fixture!)
  const announcementsWithText = resolvedAnnouncements.map((a) => {
    const slot = textBySlotKey.get(a.textSlotKey);
    return {
      ...a,
      title: slot?.title ?? null,
      body: slot?.text ?? null,
      correctionTitle: slot?.correctionTitle ?? null,
      correctionBody: slot?.correctionBody ?? null,
    };
  });
  const concernsWithText = resolvedConcerns.map((con) => ({
    ...con,
    messages: con.messages.map((m) => ({
      ...m,
      body: textBySlotKey.get(m.textSlotKey)?.text ?? null,
    })),
  }));
  const notesWithText = resolvedAcademicNotes.map((nt) => ({
    ...nt,
    body: textBySlotKey.get(nt.textSlotKey)?.text ?? null,
  }));
  const sharedStudentsWithText = resolvedSharedStudents.map((st) => ({
    ...st,
    secondaryAcademy: {
      ...st.secondaryAcademy,
      activity: {
        ...st.secondaryAcademy.activity,
        noteBody: textBySlotKey.get(st.secondaryAcademy.activity.noteSlotKey)?.text ?? null,
      },
    },
  }));

  if (errors.length > 0) {
    return { valid: false, errors, compiled: null };
  }

  const domains = {
    sharedMultiAcademyStudent: {
      primaryAcademyKey: d1.primaryAcademyKey,
      secondaryAcademyKey: d1.secondaryAcademyKey,
      enforceSingleAcademyStaff: true,
      externalDeliverySuppressed: true,
      students: sharedStudentsWithText,
    },
    studentAndParentAccess: {
      externalDeliverySuppressed: true,
      accessGrants: resolvedAccessGrants,
      selfServeExtensions: resolvedSelfServeExtensions,
      parentReportLinks: resolvedParentReportLinks,
      parentMessaging: { ...d2.parentMessaging, academyId: parentMessagingAcademy?.id ?? null },
      bookingLinks: resolvedBookingLinks,
      studentPreferences: resolvedStudentPreferences,
    },
    announcementsAndNotifications: {
      externalDeliverySuppressed: true,
      instructorScopes: resolvedInstructorScopes,
      announcements: announcementsWithText,
      notifications: resolvedNotifications,
    },
    concernsAndMessaging: {
      concerns: concernsWithText,
    },
    questionBankAndOnlineExams: {
      labels: resolvedQbLabels,
      collections: resolvedQbCollections,
      questions: resolvedQbQuestions,
      onlineExams: resolvedOnlineExams,
    },
    paymentsAndEntitlements: {
      couponTypes: resolvedCouponTypes,
      couponBatches: resolvedCouponBatches,
      coupons: resolvedCoupons,
      redemptions: resolvedRedemptions,
      entitlementChains: resolvedEntitlementChains,
    },
    lifecycleEdgeCases: {
      lateJoinerPolicy: { ...d7.lateJoinerPolicy, studentId: lateStudent?.id ?? null },
      suspensionEvents: resolvedSuspensions,
      archivedStudents: resolvedArchivedStudents,
      replacementAttendance: d7.replacementAttendance,
      resultCorrections: resolvedResultCorrections,
      academicNotes: notesWithText,
      lessonLifecycleStates: d7.lessonLifecycleStates,
      assignmentWorkOverrides: resolvedAssignmentWorkOverrides,
    },
    staffRolesAndWorkflows: {
      enforceSingleAcademyStaff: true,
      roleAssignments: resolvedRoleAssignments,
      suspendedStaff: resolvedSuspendedStaff,
      invitations: resolvedInvitations,
      workflowChecks: resolvedWorkflowChecks,
    },
  };

  const fixtureHash = stableHash(fixture);
  const textHash = stableHash(resolvedTextPayload.slots);
  const planHash = stableHash({
    recipeVersion,
    seed,
    referenceDate: horizon.referenceDate,
    fixtureHash,
    textHash,
  });
  const invocationId = deriveV9InvocationId(recipeVersion, seed, horizon.referenceDate, planHash);

  const compiled = {
    schema: V9_FIXTURE_SCHEMA,
    schemaVersion: V9_FIXTURE_SCHEMA_VERSION,
    fixtureKey: fixture.fixtureKey,
    metadata: {
      recipeVersion,
      seed,
      horizon,
      fixtureHash,
      textHash,
      planHash,
      invocationId,
      textProvenance: resolvedTextPayload.provenance ?? { mode: "offline", model: null },
      outboundDeliveriesPlanned: 0,
      externalDeliverySuppressed: true,
    },
    academies: { primary: primaryAcademy, secondary: secondaryAcademy },
    domains,
    textSlots,
    counts: summarizeV9Counts(domains),
  };

  compiled.applyPlan = buildV9ApplyPlan(compiled);
  return { valid: true, errors: [], compiled };
}

export function summarizeV9Counts(domains) {
  return {
    sharedStudents: domains.sharedMultiAcademyStudent.students.length,
    accessGrants: domains.studentAndParentAccess.accessGrants.length,
    selfServeExtensions: domains.studentAndParentAccess.selfServeExtensions.length,
    parentReportLinks: domains.studentAndParentAccess.parentReportLinks.length,
    bookingLinks: domains.studentAndParentAccess.bookingLinks.length,
    studentPreferences: domains.studentAndParentAccess.studentPreferences.length,
    instructorScopes: domains.announcementsAndNotifications.instructorScopes.length,
    announcements: domains.announcementsAndNotifications.announcements.length,
    notifications: domains.announcementsAndNotifications.notifications.length,
    concerns: domains.concernsAndMessaging.concerns.length,
    concernMessages: domains.concernsAndMessaging.concerns.reduce((n, c) => n + c.messages.length, 0),
    questionBankLabels: domains.questionBankAndOnlineExams.labels.length,
    questionBankCollections: domains.questionBankAndOnlineExams.collections.length,
    questionBankQuestions: domains.questionBankAndOnlineExams.questions.length,
    onlineExams: domains.questionBankAndOnlineExams.onlineExams.length,
    couponTypes: domains.paymentsAndEntitlements.couponTypes.length,
    couponBatches: domains.paymentsAndEntitlements.couponBatches.length,
    coupons: domains.paymentsAndEntitlements.coupons.length,
    couponRedemptions: domains.paymentsAndEntitlements.redemptions.length,
    entitlementChains: domains.paymentsAndEntitlements.entitlementChains.length,
    suspensionEvents: domains.lifecycleEdgeCases.suspensionEvents.length,
    archivedStudents: domains.lifecycleEdgeCases.archivedStudents.length,
    resultCorrections: domains.lifecycleEdgeCases.resultCorrections.length,
    academicNotes: domains.lifecycleEdgeCases.academicNotes.length,
    assignmentWorkOverrides: domains.lifecycleEdgeCases.assignmentWorkOverrides.length,
    staffRoleAssignments: domains.staffRolesAndWorkflows.roleAssignments.length,
    suspendedStaff: domains.staffRolesAndWorkflows.suspendedStaff.length,
    staffInvitations: domains.staffRolesAndWorkflows.invitations.length,
    workflowChecks: domains.staffRolesAndWorkflows.workflowChecks.length,
  };
}

/** Deterministic idempotent apply plan mapping V9 domains to `dev:data` typed operations and transactional loader sections. */
export function buildV9ApplyPlan(compiled) {
  const { domains, metadata } = compiled;
  const devDataOperations = [
    ...domains.sharedMultiAcademyStudent.students.map((st) => ({
      domain: "sharedMultiAcademyStudent",
      operation: "shared-student.link",
      keyLabel: `v9:shared-student:${st.key}`,
      academyKey: st.secondaryAcademy.academyKey,
      sourceAcademyKey: st.primaryAcademy.academyKey,
      logicalKey: st.key,
    })),
    ...domains.announcementsAndNotifications.instructorScopes.map((sc) => ({
      domain: "announcementsAndNotifications",
      operation: "announcement-as.apply",
      command: "scope",
      keyLabel: `v9:scope:${sc.instructorStaffKey}`,
      academyKey: sc.academyKey,
      logicalKey: sc.instructorStaffKey,
    })),
    ...domains.announcementsAndNotifications.announcements.map((a) => ({
      domain: "announcementsAndNotifications",
      operation: "announcement-as.apply",
      command: "save",
      keyLabel: `v9:announcement:${a.key}`,
      academyKey: a.academyKey,
      logicalKey: a.key,
      state: a.state,
    })),
    ...domains.concernsAndMessaging.concerns.flatMap((con) => con.messages.map((m) => ({
      domain: "concernsAndMessaging",
      operation: "concern.message",
      keyLabel: `v9:concern-msg:${m.key}`,
      academyKey: con.academyKey,
      logicalKey: m.key,
      concernKey: con.key,
    }))),
    ...domains.lifecycleEdgeCases.academicNotes.filter((n) => !n.deleted).map((nt) => ({
      domain: "lifecycleEdgeCases",
      operation: "note.create",
      keyLabel: `v9:note:${nt.key}`,
      academyKey: nt.academyKey,
      logicalKey: nt.key,
    })),
    ...domains.lifecycleEdgeCases.assignmentWorkOverrides.map((ov) => ({
      domain: "lifecycleEdgeCases",
      operation: "assignment.work",
      keyLabel: `v9:work:${ov.key}`,
      academyKey: ov.academyKey,
      logicalKey: ov.key,
    })),
  ];

  const transactionalLoaderSections = [
    { domain: "studentAndParentAccess", tables: ["content_access_grants", "content_access_revocations", "parent_report_links", "student_booking_links", "student_preferences"], count: domains.studentAndParentAccess.accessGrants.length + domains.studentAndParentAccess.parentReportLinks.length },
    { domain: "questionBankAndOnlineExams", tables: ["labels", "question_bank_collections", "question_bank_questions", "question_bank_memberships", "question_bank_assessment_links", "exams"], count: domains.questionBankAndOnlineExams.questions.length + domains.questionBankAndOnlineExams.onlineExams.length },
    { domain: "paymentsAndEntitlements", tables: ["content_coupon_types", "content_coupon_batches", "content_coupons", "content_coupon_redemptions"], count: domains.paymentsAndEntitlements.coupons.length + domains.paymentsAndEntitlements.redemptions.length },
    { domain: "lifecycleEdgeCases", tables: ["student_access_suspension_events", "annual_student_records", "assignment_corrections"], count: domains.lifecycleEdgeCases.suspensionEvents.length + domains.lifecycleEdgeCases.archivedStudents.length },
    { domain: "staffRolesAndWorkflows", tables: ["academy_memberships", "staff_invitations"], count: domains.staffRolesAndWorkflows.suspendedStaff.length + domains.staffRolesAndWorkflows.invitations.length },
  ];

  return {
    planHash: metadata.planHash,
    invocationId: metadata.invocationId,
    horizon: metadata.horizon,
    idempotent: true,
    externalDeliverySuppressed: true,
    devDataOperations,
    transactionalLoaderSections,
  };
}

/** Validates a compiled V9 overlay attached to an `edra-dev-v9` scenario (called by `validateScenario`). */
export function validateCompiledV9(compiled, scenario) {
  const errors = [];
  if (!compiled || compiled.schema !== V9_FIXTURE_SCHEMA || compiled.schemaVersion !== V9_FIXTURE_SCHEMA_VERSION) {
    return ["missing or invalid compiled V9 fixture overlay"];
  }
  for (const domain of V9_DOMAINS) {
    if (!compiled.domains?.[domain]) errors.push(`v9 missing domain ${domain}`);
  }
  if (!compiled.metadata?.externalDeliverySuppressed || compiled.metadata.outboundDeliveriesPlanned !== 0) {
    errors.push("v9 must enforce external delivery suppression with zero outbound deliveries");
  }
  if (compiled.metadata?.horizon?.referenceDate !== scenario.config.referenceDate) {
    errors.push("v9 horizon referenceDate differs from scenario config.referenceDate");
  }
  if (compiled.academies?.primary?.key === compiled.academies?.secondary?.key) {
    errors.push("v9 primary and secondary academies must be distinct");
  }
  if (compiled.academies?.primary?.developerRole === "owner" || compiled.academies?.secondary?.developerRole === "owner") {
    errors.push("v9 developer role must never be owner");
  }
  const shared = compiled.domains?.sharedMultiAcademyStudent?.students ?? [];
  if (shared.length < 1) errors.push("v9 must include at least one shared multi-academy student");
  for (const st of shared) {
    if (st.primaryAcademy.academyId === st.secondaryAcademy.academyId) {
      errors.push(`${st.key} must span two distinct academies`);
    }
    if (st.primaryAcademy.annualRecordId === st.secondaryAcademy.annualRecordId) {
      errors.push(`${st.key} must have distinct annual record IDs per academy`);
    }
    if (!st.externalDeliverySuppressed) errors.push(`${st.key} must suppress external deliveries`);
  }
  const staffAcademies = new Map();
  for (const ra of compiled.domains?.staffRolesAndWorkflows?.roleAssignments ?? []) {
    const prev = staffAcademies.get(ra.staffKey);
    if (prev && prev !== ra.academyKey) errors.push(`staff ${ra.staffKey} cannot span multiple academies`);
    staffAcademies.set(ra.staffKey, ra.academyKey);
  }
  return errors;
}
