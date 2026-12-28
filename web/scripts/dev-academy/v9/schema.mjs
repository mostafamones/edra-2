// Versioned schemas and redaction/safety validators for Edra V9 dev-academy fixtures and bounded AI text payloads.
// Pure module: zero I/O, zero network, zero external dependencies.
//
// Separation of responsibilities:
//   1. `edra-dev-v9-fixture` (schemaVersion 1): deterministic, reviewable structured fixture covering all 8 Edra
//      domains using logical keys only (raw UUIDs are forbidden).
//   2. `edra-dev-v9-text-payload` (schemaVersion 1): bounded contextual text backfill ONLY (`concern_message`,
//      `announcement_body`, `academic_note`) generated after deterministic records exist, never structural data.

import { isCalendarDate } from "../time.mjs";

export const V9_RECIPE_VERSION = "edra-dev-v9";
export const V9_FIXTURE_SCHEMA = "edra-dev-v9-fixture";
export const V9_FIXTURE_SCHEMA_VERSION = 1;
export const V9_TEXT_PAYLOAD_SCHEMA = "edra-dev-v9-text-payload";
export const V9_TEXT_PAYLOAD_SCHEMA_VERSION = 1;

export const V9_DOMAINS = Object.freeze([
  "sharedMultiAcademyStudent",
  "studentAndParentAccess",
  "announcementsAndNotifications",
  "concernsAndMessaging",
  "questionBankAndOnlineExams",
  "paymentsAndEntitlements",
  "lifecycleEdgeCases",
  "staffRolesAndWorkflows",
]);

export const V9_TEXT_SLOT_KINDS = Object.freeze([
  "concern_message",
  "announcement_body",
  "academic_note",
]);

export const TEXT_LIMITS = Object.freeze({
  announcementTitle: 150,
  announcementBody: 5000,
  concernMessage: 4000,
  academicNote: 5000,
});

export const COUPON_CODE_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;
export const LOGICAL_KEY_PATTERN = /^[a-z0-9]+(?:[:_-][a-z0-9]+)+$/;
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const HHMM_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export const UUID_LIKE_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const STAFF_ROLES = new Set(["owner", "head_admin", "admin", "instructor"]);
const PARTICIPATION_MODES = new Set(["in_person", "online_only"]);
const ANNOUNCEMENT_MODES = new Set(["students", "staff"]);
const ANNOUNCEMENT_DELIVERIES = new Set(["students", "parents", "both"]);
const ANNOUNCEMENT_STATES = new Set(["draft", "scheduled", "published", "withdrawn"]);
const ANNOUNCEMENT_TARGET_KINDS = new Set(["academy", "level", "group", "session", "assignment", "exam", "student", "staff"]);
const RECIPIENT_KINDS = new Set(["student", "parent", "staff"]);
const CONCERN_KINDS = new Set(["staff_room", "formal", "direct"]);
const CONCERN_STATES = new Set(["open", "settled", "reopened"]);
const CONCERN_RECORD_KINDS = new Set(["student", "group", "session", "schedule", "assessment", "content_lesson"]);
const QB_COLLECTION_KINDS = new Set(["topic", "source_document", "source_section", "custom"]);
const QB_QUESTION_KINDS = new Set(["multiple_choice", "written_work"]);
const EXAM_MODES = new Set(["online_auto", "online_mixed", "open", "upcoming"]);
const EXAM_WORK_STATES = new Set(["draft_saved", "submitted_unmarked", "partially_marked", "marked_private", "announced", "timer_expired_announced"]);
const COUPON_STATES = new Set(["available", "redeemed", "revoked"]);
const GRANT_STATES = new Set(["active", "expired", "extended", "revoked"]);
const GRANT_KINDS = new Set(["attendance", "staff", "staff_extension", "coupon", "self_serve_extension"]);
const PARENT_LINK_STATES = new Set(["active", "rotated", "revoked"]);
const INVITATION_STATUSES = new Set(["pending", "accepted", "revoked"]);
const LESSON_STATES = new Set(["draft", "review", "published", "published_edited", "archived"]);
const SUSPENSION_ACTIONS = new Set(["suspended", "restored"]);
const ASSIGNMENT_WORK_STATES = new Set(["expected", "submitted", "late", "missing", "excused"]);
const LEVEL_KEYS = new Set(["preparatory-3", "secondary-2"]);
const TRACK_KEYS = new Set(["scientific", "literature"]);

const SAFETY_CHECKS = [
  { code: "unsafe_uuid", pattern: UUID_LIKE_PATTERN, message: "must not contain raw UUIDs" },
  {
    code: "unsafe_phone",
    pattern: /(?:\+?20[\s.-]*1[0125](?:[\s.-]*\d){8}\b|\b01[0125](?:[\s.-]*\d){8}\b|\+\d{1,3}[\s.-]?\d{3,4}[\s.-]?\d{3,4}[\s.-]?\d{2,4})/,
    message: "must not contain phone numbers",
  },
  { code: "unsafe_email", pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i, message: "must not contain email addresses" },
  {
    code: "unsafe_secret",
    pattern: /(?:\bAIza[0-9A-Za-z_-]{20,}\b|\bsk-[A-Za-z0-9_-]{16,}\b|\bwhsec_[A-Za-z0-9+/=_-]+\b|\bBearer\s+[A-Za-z0-9._-]{8,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|\b(?:SUPABASE_SERVICE_ROLE_KEY|GOOGLE_GENERATIVE_AI_API_KEY|SEND_SMS_HOOK_SECRET|EDRA_DEV_ACADEMY_ENCRYPTION_KEY)\b|\bpassword\s*[:=]\s*\S+)/i,
    message: "must not contain credentials, tokens, or secret identifiers",
  },
  {
    code: "unsafe_injection",
    pattern: /(?:<\s*script\b|<\s*\/\s*script\s*>|\bjavascript\s*:|\b(?:drop|alter|truncate)\s+table\b|\bdelete\s+from\b|\binsert\s+into\b|\bselect\s+\*\s+from\b|\bunion\s+select\b)/i,
    message: "must not contain HTML script or SQL injection payloads",
  },
  { code: "unsafe_control_char", pattern: /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/, message: "must not contain control characters" },
];

export function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isUuidLike(value) {
  return typeof value === "string" && UUID_LIKE_PATTERN.test(value);
}

export function checkTextSafety(value, path) {
  const issues = [];
  if (typeof value !== "string") return [{ path, code: "invalid_type", message: "must be a string" }];
  for (const rule of SAFETY_CHECKS) {
    if (rule.pattern.test(value)) issues.push({ path, code: rule.code, message: rule.message });
  }
  return issues;
}

function createCollector() {
  const errors = [];
  const push = (path, code, message) => errors.push({ path, code, message });

  const expectObject = (value, path, allowedKeys) => {
    if (!isPlainObject(value)) {
      push(path, "invalid_type", "expected an object");
      return false;
    }
    if (allowedKeys) {
      const allowed = new Set(allowedKeys);
      for (const key of Object.keys(value)) {
        if (!allowed.has(key)) push(`${path}.${key}`, "unknown_key", `unexpected property "${key}"`);
      }
    }
    return true;
  };

  const expectArray = (value, path, { min = 0, max = 500 } = {}) => {
    if (!Array.isArray(value)) {
      push(path, "invalid_type", "expected an array");
      return false;
    }
    if (value.length < min || value.length > max) {
      push(path, "invalid_length", `expected array length between ${min} and ${max}, got ${value.length}`);
    }
    return true;
  };

  const expectString = (value, path, { min = 1, max = 500, trimmed = true, pattern = null } = {}) => {
    if (typeof value !== "string") {
      push(path, "invalid_type", "expected a string");
      return false;
    }
    if (trimmed && value !== value.trim()) push(path, "untrimmed", "must not have leading or trailing whitespace");
    if (value.length < min || value.length > max) {
      push(path, "invalid_length", `length must be between ${min} and ${max}`);
    }
    if (pattern && !pattern.test(value)) push(path, "invalid_format", `does not match required format`);
    return true;
  };

  const expectLogicalKey = (value, path, prefix = null) => {
    if (typeof value !== "string") {
      push(path, "invalid_type", "expected a logical key string");
      return false;
    }
    if (isUuidLike(value)) {
      push(path, "raw_uuid_forbidden", "logical keys must not be UUIDs");
      return false;
    }
    if (!LOGICAL_KEY_PATTERN.test(value) || value.length > 96) {
      push(path, "invalid_logical_key", `invalid logical key "${value}"`);
      return false;
    }
    if (prefix && !value.startsWith(prefix)) {
      push(path, "invalid_key_prefix", `expected logical key starting with "${prefix}"`);
      return false;
    }
    return true;
  };

  const expectEnum = (value, path, allowed) => {
    if (typeof value !== "string" || !allowed.has(value)) {
      push(path, "invalid_enum", `must be one of: ${[...allowed].join(", ")}`);
      return false;
    }
    return true;
  };

  const expectBool = (value, path, exact = null) => {
    if (typeof value !== "boolean") {
      push(path, "invalid_type", "expected a boolean");
      return false;
    }
    if (exact !== null && value !== exact) {
      push(path, "invalid_value", `must be ${exact}`);
      return false;
    }
    return true;
  };

  const expectInt = (value, path, { min = -3650, max = 3650 } = {}) => {
    if (!Number.isInteger(value) || value < min || value > max) {
      push(path, "invalid_number", `expected an integer between ${min} and ${max}`);
      return false;
    }
    return true;
  };

  const expectNumber = (value, path, { min = 0, max = 10000 } = {}) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
      push(path, "invalid_number", `expected a finite number between ${min} and ${max}`);
      return false;
    }
    return true;
  };

  const expectTimeSpec = (value, path) => {
    if (!expectObject(value, path, ["dayOffset", "time", "iso"])) return false;
    if (value.iso !== undefined) {
      if (typeof value.iso !== "string" || Number.isNaN(Date.parse(value.iso))) {
        push(`${path}.iso`, "invalid_datetime", "expected a valid ISO-8601 datetime string");
        return false;
      }
      return true;
    }
    expectInt(value.dayOffset, `${path}.dayOffset`, { min: -365, max: 365 });
    expectString(value.time, `${path}.time`, { min: 5, max: 5, pattern: HHMM_PATTERN });
    return true;
  };

  const rejectUuidsDeep = (value, path) => {
    if (typeof value === "string") {
      if (isUuidLike(value)) push(path, "raw_uuid_forbidden", "fixture JSON must use logical keys, never raw UUIDs");
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => rejectUuidsDeep(item, `${path}[${index}]`));
      return;
    }
    if (isPlainObject(value)) {
      for (const [k, v] of Object.entries(value)) {
        if (isUuidLike(k)) push(`${path}.${k}`, "raw_uuid_forbidden", "object keys must not be UUIDs");
        rejectUuidsDeep(v, `${path}.${k}`);
      }
    }
  };

  return {
    errors, push, expectObject, expectArray, expectString, expectLogicalKey,
    expectEnum, expectBool, expectInt, expectNumber, expectTimeSpec, rejectUuidsDeep,
  };
}

/** Validates a reviewable V9 structured fixture JSON document against schema v1 (logical keys only, no UUIDs). */
export function validateV9FixtureSchema(raw) {
  const c = createCollector();
  if (!c.expectObject(raw, "$", ["schema", "schemaVersion", "fixtureKey", "description", "academies", "domains"])) {
    return { valid: false, errors: c.errors };
  }
  c.rejectUuidsDeep(raw, "$");

  if (raw.schema !== V9_FIXTURE_SCHEMA) c.push("$.schema", "invalid_schema", `expected "${V9_FIXTURE_SCHEMA}"`);
  if (raw.schemaVersion !== V9_FIXTURE_SCHEMA_VERSION) c.push("$.schemaVersion", "invalid_schema_version", `expected ${V9_FIXTURE_SCHEMA_VERSION}`);
  c.expectLogicalKey(raw.fixtureKey, "$.fixtureKey");
  c.expectString(raw.description, "$.description", { min: 1, max: 300 });

  // Academies: primary + secondary, distinct logical keys, non-owner developer role, delivery suppression enforced.
  if (c.expectObject(raw.academies, "$.academies", ["primary", "secondary"])) {
    for (const slot of ["primary", "secondary"]) {
      const a = raw.academies[slot];
      const p = `$.academies.${slot}`;
      if (c.expectObject(a, p, ["key", "slug", "name", "subject", "developerRole", "externalDeliverySuppressed"])) {
        c.expectLogicalKey(a.key, `${p}.key`, "academy:");
        c.expectString(a.slug, `${p}.slug`, { min: 2, max: 50, pattern: SLUG_PATTERN });
        c.expectString(a.name, `${p}.name`, { min: 1, max: 100 });
        c.expectString(a.subject, `${p}.subject`, { min: 1, max: 60 });
        if (a.developerRole !== "instructor" && a.developerRole !== "admin" && a.developerRole !== "head_admin") {
          c.push(`${p}.developerRole`, "invalid_developer_role", "developerRole must be a non-owner staff role (instructor, admin, or head_admin)");
        }
        c.expectBool(a.externalDeliverySuppressed, `${p}.externalDeliverySuppressed`, true);
      }
    }
    if (raw.academies.primary?.key && raw.academies.primary.key === raw.academies.secondary?.key) {
      c.push("$.academies.secondary.key", "duplicate_academy_key", "secondary academy key must differ from primary");
    }
    if (raw.academies.primary?.slug && raw.academies.primary.slug === raw.academies.secondary?.slug) {
      c.push("$.academies.secondary.slug", "duplicate_academy_slug", "secondary academy slug must differ from primary");
    }
  }

  if (!c.expectObject(raw.domains, "$.domains", V9_DOMAINS)) {
    return { valid: false, errors: c.errors };
  }
  for (const domain of V9_DOMAINS) {
    if (!(domain in raw.domains)) c.push(`$.domains.${domain}`, "missing_domain", `domain "${domain}" is required`);
  }

  // Domain 1: Shared multi-academy student
  const d1 = raw.domains.sharedMultiAcademyStudent;
  if (d1 !== undefined && c.expectObject(d1, "$.domains.sharedMultiAcademyStudent", [
    "primaryAcademyKey", "secondaryAcademyKey", "students", "enforceSingleAcademyStaff", "externalDeliverySuppressed",
  ])) {
    c.expectLogicalKey(d1.primaryAcademyKey, "$.domains.sharedMultiAcademyStudent.primaryAcademyKey", "academy:");
    c.expectLogicalKey(d1.secondaryAcademyKey, "$.domains.sharedMultiAcademyStudent.secondaryAcademyKey", "academy:");
    c.expectBool(d1.enforceSingleAcademyStaff, "$.domains.sharedMultiAcademyStudent.enforceSingleAcademyStaff", true);
    c.expectBool(d1.externalDeliverySuppressed, "$.domains.sharedMultiAcademyStudent.externalDeliverySuppressed", true);
    if (c.expectArray(d1.students, "$.domains.sharedMultiAcademyStudent.students", { min: 1, max: 20 })) {
      d1.students.forEach((s, i) => {
        const p = `$.domains.sharedMultiAcademyStudent.students[${i}]`;
        if (!c.expectObject(s, p, [
          "key", "personaKey", "sourceStudentKey", "targetLogicalAccountKey", "targetPlacement", "secondaryActivity", "externalDeliverySuppressed",
        ])) return;
        c.expectLogicalKey(s.key, `${p}.key`, "shared-student:");
        if (s.personaKey !== undefined) c.expectLogicalKey(s.personaKey, `${p}.personaKey`, "shared:");
        c.expectLogicalKey(s.sourceStudentKey, `${p}.sourceStudentKey`, "student:");
        c.expectLogicalKey(s.targetLogicalAccountKey, `${p}.targetLogicalAccountKey`, "account:student:");
        c.expectBool(s.externalDeliverySuppressed, `${p}.externalDeliverySuppressed`, true);
        if (c.expectObject(s.targetPlacement, `${p}.targetPlacement`, ["academyKey", "levelKey", "track", "participationType", "groupKey", "enrolledAt"])) {
          c.expectLogicalKey(s.targetPlacement.academyKey, `${p}.targetPlacement.academyKey`, "academy:");
          c.expectEnum(s.targetPlacement.levelKey, `${p}.targetPlacement.levelKey`, LEVEL_KEYS);
          if (s.targetPlacement.track !== null) c.expectEnum(s.targetPlacement.track, `${p}.targetPlacement.track`, TRACK_KEYS);
          c.expectEnum(s.targetPlacement.participationType, `${p}.targetPlacement.participationType`, PARTICIPATION_MODES);
          if (s.targetPlacement.groupKey !== null) c.expectLogicalKey(s.targetPlacement.groupKey, `${p}.targetPlacement.groupKey`, "group:");
          c.expectTimeSpec(s.targetPlacement.enrolledAt, `${p}.targetPlacement.enrolledAt`);
        }
        if (c.expectObject(s.secondaryActivity, `${p}.secondaryActivity`, ["lessonStates", "noteSlotKey", "noteVisibility", "recordedAt"])) {
          if (c.expectArray(s.secondaryActivity.lessonStates, `${p}.secondaryActivity.lessonStates`, { min: 1, max: 10 })) {
            s.secondaryActivity.lessonStates.forEach((ls, j) => {
              const lp = `${p}.secondaryActivity.lessonStates[${j}]`;
              if (c.expectObject(ls, lp, ["lessonKey", "state"])) {
                c.expectLogicalKey(ls.lessonKey, `${lp}.lessonKey`, "lesson:");
                c.expectEnum(ls.state, `${lp}.state`, new Set(["unopened", "partial", "completed"]));
              }
            });
          }
          c.expectLogicalKey(s.secondaryActivity.noteSlotKey, `${p}.secondaryActivity.noteSlotKey`, "note:");
          if (c.expectObject(s.secondaryActivity.noteVisibility, `${p}.secondaryActivity.noteVisibility`, ["student", "parent"])) {
            c.expectBool(s.secondaryActivity.noteVisibility.student, `${p}.secondaryActivity.noteVisibility.student`);
            c.expectBool(s.secondaryActivity.noteVisibility.parent, `${p}.secondaryActivity.noteVisibility.parent`);
          }
          c.expectTimeSpec(s.secondaryActivity.recordedAt, `${p}.secondaryActivity.recordedAt`);
        }
      });
    }
  }

  // Domain 2: Student and parent access
  const d2 = raw.domains.studentAndParentAccess;
  if (d2 !== undefined && c.expectObject(d2, "$.domains.studentAndParentAccess", [
    "accessGrants", "selfServeExtensions", "parentReportLinks", "parentMessaging", "bookingLinks", "studentPreferences", "externalDeliverySuppressed",
  ])) {
    c.expectBool(d2.externalDeliverySuppressed, "$.domains.studentAndParentAccess.externalDeliverySuppressed", true);
    if (c.expectArray(d2.accessGrants, "$.domains.studentAndParentAccess.accessGrants", { min: 1, max: 50 })) {
      d2.accessGrants.forEach((g, i) => {
        const p = `$.domains.studentAndParentAccess.accessGrants[${i}]`;
        if (!c.expectObject(g, p, ["key", "academyKey", "studentKey", "lessonKey", "kind", "state", "actorStaffKey", "startsAt", "durationDays", "revokedAt", "reason"])) return;
        c.expectLogicalKey(g.key, `${p}.key`, "grant:");
        c.expectLogicalKey(g.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(g.studentKey, `${p}.studentKey`, "student:");
        c.expectLogicalKey(g.lessonKey, `${p}.lessonKey`, "lesson:");
        c.expectEnum(g.kind, `${p}.kind`, GRANT_KINDS);
        c.expectEnum(g.state, `${p}.state`, GRANT_STATES);
        c.expectLogicalKey(g.actorStaffKey, `${p}.actorStaffKey`, "staff:");
        c.expectTimeSpec(g.startsAt, `${p}.startsAt`);
        c.expectInt(g.durationDays, `${p}.durationDays`, { min: 1, max: 365 });
        if (g.revokedAt !== null) c.expectTimeSpec(g.revokedAt, `${p}.revokedAt`);
        if (g.reason !== null) c.expectString(g.reason, `${p}.reason`, { min: 1, max: 200 });
      });
    }
    if (c.expectArray(d2.selfServeExtensions, "$.domains.studentAndParentAccess.selfServeExtensions", { min: 1, max: 20 })) {
      d2.selfServeExtensions.forEach((ex, i) => {
        const p = `$.domains.studentAndParentAccess.selfServeExtensions[${i}]`;
        if (!c.expectObject(ex, p, ["key", "academyKey", "studentKey", "lessonKey", "grantedAt", "durationHours"])) return;
        c.expectLogicalKey(ex.key, `${p}.key`, "extension:");
        c.expectLogicalKey(ex.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(ex.studentKey, `${p}.studentKey`, "student:");
        c.expectLogicalKey(ex.lessonKey, `${p}.lessonKey`, "lesson:");
        c.expectTimeSpec(ex.grantedAt, `${p}.grantedAt`);
        c.expectInt(ex.durationHours, `${p}.durationHours`, { min: 1, max: 168 });
      });
    }
    if (c.expectArray(d2.parentReportLinks, "$.domains.studentAndParentAccess.parentReportLinks", { min: 1, max: 30 })) {
      d2.parentReportLinks.forEach((pr, i) => {
        const p = `$.domains.studentAndParentAccess.parentReportLinks[${i}]`;
        if (!c.expectObject(pr, p, ["key", "academyKey", "studentKey", "state", "createdByStaffKey", "createdAt", "revokedAt"])) return;
        c.expectLogicalKey(pr.key, `${p}.key`, "parent-link:");
        c.expectLogicalKey(pr.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(pr.studentKey, `${p}.studentKey`, "student:");
        c.expectEnum(pr.state, `${p}.state`, PARENT_LINK_STATES);
        c.expectLogicalKey(pr.createdByStaffKey, `${p}.createdByStaffKey`, "staff:");
        c.expectTimeSpec(pr.createdAt, `${p}.createdAt`);
        if (pr.revokedAt !== null) c.expectTimeSpec(pr.revokedAt, `${p}.revokedAt`);
      });
    }
    if (c.expectObject(d2.parentMessaging, "$.domains.studentAndParentAccess.parentMessaging", ["academyKey", "enabled", "externalDeliverySuppressed", "consentedStudentKeys"])) {
      c.expectLogicalKey(d2.parentMessaging.academyKey, "$.domains.studentAndParentAccess.parentMessaging.academyKey", "academy:");
      c.expectBool(d2.parentMessaging.enabled, "$.domains.studentAndParentAccess.parentMessaging.enabled");
      c.expectBool(d2.parentMessaging.externalDeliverySuppressed, "$.domains.studentAndParentAccess.parentMessaging.externalDeliverySuppressed", true);
      if (c.expectArray(d2.parentMessaging.consentedStudentKeys, "$.domains.studentAndParentAccess.parentMessaging.consentedStudentKeys", { min: 1, max: 50 })) {
        d2.parentMessaging.consentedStudentKeys.forEach((sk, i) => c.expectLogicalKey(sk, `$.domains.studentAndParentAccess.parentMessaging.consentedStudentKeys[${i}]`, "student:"));
      }
    }
    if (c.expectArray(d2.bookingLinks, "$.domains.studentAndParentAccess.bookingLinks", { min: 1, max: 10 })) {
      d2.bookingLinks.forEach((bl, i) => {
        const p = `$.domains.studentAndParentAccess.bookingLinks[${i}]`;
        if (!c.expectObject(bl, p, ["key", "academyKey", "levelKey", "active", "createdByStaffKey", "createdAt", "expiresAt"])) return;
        c.expectLogicalKey(bl.key, `${p}.key`, "booking-link:");
        c.expectLogicalKey(bl.academyKey, `${p}.academyKey`, "academy:");
        c.expectEnum(bl.levelKey, `${p}.levelKey`, LEVEL_KEYS);
        c.expectBool(bl.active, `${p}.active`);
        c.expectLogicalKey(bl.createdByStaffKey, `${p}.createdByStaffKey`, "staff:");
        c.expectTimeSpec(bl.createdAt, `${p}.createdAt`);
        c.expectTimeSpec(bl.expiresAt, `${p}.expiresAt`);
      });
    }
    if (c.expectArray(d2.studentPreferences, "$.domains.studentAndParentAccess.studentPreferences", { min: 1, max: 30 })) {
      d2.studentPreferences.forEach((sp, i) => {
        const p = `$.domains.studentAndParentAccess.studentPreferences[${i}]`;
        if (!c.expectObject(sp, p, ["studentKey", "locale", "theme", "inAppNotifications"])) return;
        c.expectLogicalKey(sp.studentKey, `${p}.studentKey`, "student:");
        c.expectEnum(sp.locale, `${p}.locale`, new Set(["en", "ar"]));
        c.expectEnum(sp.theme, `${p}.theme`, new Set(["system", "light", "dark"]));
        c.expectBool(sp.inAppNotifications, `${p}.inAppNotifications`);
      });
    }
  }

  // Domain 3: Announcements and notifications
  const d3 = raw.domains.announcementsAndNotifications;
  if (d3 !== undefined && c.expectObject(d3, "$.domains.announcementsAndNotifications", [
    "instructorScopes", "announcements", "notifications", "externalDeliverySuppressed",
  ])) {
    c.expectBool(d3.externalDeliverySuppressed, "$.domains.announcementsAndNotifications.externalDeliverySuppressed", true);
    if (c.expectArray(d3.instructorScopes, "$.domains.announcementsAndNotifications.instructorScopes", { min: 1, max: 20 })) {
      d3.instructorScopes.forEach((sc, i) => {
        const p = `$.domains.announcementsAndNotifications.instructorScopes[${i}]`;
        if (!c.expectObject(sc, p, ["academyKey", "instructorStaffKey", "assignedByStaffKey", "items"])) return;
        c.expectLogicalKey(sc.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(sc.instructorStaffKey, `${p}.instructorStaffKey`, "staff:");
        c.expectLogicalKey(sc.assignedByStaffKey, `${p}.assignedByStaffKey`, "staff:");
        if (c.expectArray(sc.items, `${p}.items`, { min: 0, max: 20 })) {
          sc.items.forEach((it, j) => {
            const ip = `${p}.items[${j}]`;
            if (!c.expectObject(it, ip, ["kind", "targetKey"])) return;
            c.expectEnum(it.kind, `${ip}.kind`, new Set(["level", "group"]));
            if (it.kind === "level") c.expectEnum(it.targetKey, `${ip}.targetKey`, LEVEL_KEYS);
            else c.expectLogicalKey(it.targetKey, `${ip}.targetKey`, "group:");
          });
        }
      });
    }
    if (c.expectArray(d3.announcements, "$.domains.announcementsAndNotifications.announcements", { min: 1, max: 50 })) {
      d3.announcements.forEach((a, i) => {
        const p = `$.domains.announcementsAndNotifications.announcements[${i}]`;
        if (!c.expectObject(a, p, [
          "key", "academyKey", "authorStaffKey", "mode", "delivery", "state", "targets",
          "linkedRecord", "publishedAt", "scheduledFor", "correctedAt", "withdrawnAt",
          "textSlotKey", "topicHint", "activity",
        ])) return;
        c.expectLogicalKey(a.key, `${p}.key`, "announcement:");
        c.expectLogicalKey(a.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(a.authorStaffKey, `${p}.authorStaffKey`, "staff:");
        c.expectEnum(a.mode, `${p}.mode`, ANNOUNCEMENT_MODES);
        if (a.mode === "staff") {
          if (a.delivery !== null) c.push(`${p}.delivery`, "invalid_delivery", "staff announcements must have delivery: null");
        } else {
          c.expectEnum(a.delivery, `${p}.delivery`, ANNOUNCEMENT_DELIVERIES);
        }
        c.expectEnum(a.state, `${p}.state`, ANNOUNCEMENT_STATES);
        if (c.expectArray(a.targets, `${p}.targets`, { min: 1, max: 25 })) {
          a.targets.forEach((t, j) => {
            const tp = `${p}.targets[${j}]`;
            if (!c.expectObject(t, tp, ["kind", "targetKey"])) return;
            c.expectEnum(t.kind, `${tp}.kind`, ANNOUNCEMENT_TARGET_KINDS);
            if (t.kind === "academy" || t.kind === "staff") {
              if (t.targetKey !== null) c.push(`${tp}.targetKey`, "invalid_target", `${t.kind} target must have targetKey: null`);
            } else if (t.kind === "level") {
              c.expectEnum(t.targetKey, `${tp}.targetKey`, LEVEL_KEYS);
            } else {
              c.expectLogicalKey(t.targetKey, `${tp}.targetKey`);
            }
          });
        }
        if (a.linkedRecord !== null) {
          if (c.expectObject(a.linkedRecord, `${p}.linkedRecord`, ["kind", "targetKey"])) {
            c.expectEnum(a.linkedRecord.kind, `${p}.linkedRecord.kind`, new Set(["session", "assignment", "exam", "content_lesson"]));
            c.expectLogicalKey(a.linkedRecord.targetKey, `${p}.linkedRecord.targetKey`);
          }
        }
        if (a.publishedAt !== null) c.expectTimeSpec(a.publishedAt, `${p}.publishedAt`);
        if (a.scheduledFor !== null) c.expectTimeSpec(a.scheduledFor, `${p}.scheduledFor`);
        if (a.correctedAt !== null) c.expectTimeSpec(a.correctedAt, `${p}.correctedAt`);
        if (a.withdrawnAt !== null) c.expectTimeSpec(a.withdrawnAt, `${p}.withdrawnAt`);
        c.expectLogicalKey(a.textSlotKey, `${p}.textSlotKey`, "announcement:");
        c.expectString(a.topicHint, `${p}.topicHint`, { min: 3, max: 160 });
        if (c.expectArray(a.activity, `${p}.activity`, { min: 0, max: 50 })) {
          a.activity.forEach((act, j) => {
            const ap = `${p}.activity[${j}]`;
            if (!c.expectObject(act, ap, ["kind", "recipientKey", "read", "emoji"])) return;
            c.expectEnum(act.kind, `${ap}.kind`, RECIPIENT_KINDS);
            c.expectLogicalKey(act.recipientKey, `${ap}.recipientKey`, act.kind === "staff" ? "staff:" : "student:");
            c.expectBool(act.read, `${ap}.read`);
            if (act.emoji !== null) c.expectString(act.emoji, `${ap}.emoji`, { min: 1, max: 16 });
          });
        }
      });
    }
    if (c.expectArray(d3.notifications, "$.domains.announcementsAndNotifications.notifications", { min: 1, max: 50 })) {
      d3.notifications.forEach((n, i) => {
        const p = `$.domains.announcementsAndNotifications.notifications[${i}]`;
        if (!c.expectObject(n, p, ["key", "academyKey", "recipientKind", "recipientKey", "sourceKind", "sourceKey", "read", "createdAt", "externalDeliverySuppressed"])) return;
        c.expectLogicalKey(n.key, `${p}.key`, "notification:");
        c.expectLogicalKey(n.academyKey, `${p}.academyKey`, "academy:");
        c.expectEnum(n.recipientKind, `${p}.recipientKind`, RECIPIENT_KINDS);
        c.expectLogicalKey(n.recipientKey, `${p}.recipientKey`, n.recipientKind === "staff" ? "staff:" : "student:");
        c.expectEnum(n.sourceKind, `${p}.sourceKind`, new Set(["announcement", "concern", "exam_result", "assignment_result", "academic_note"]));
        c.expectLogicalKey(n.sourceKey, `${p}.sourceKey`);
        c.expectBool(n.read, `${p}.read`);
        c.expectTimeSpec(n.createdAt, `${p}.createdAt`);
        c.expectBool(n.externalDeliverySuppressed, `${p}.externalDeliverySuppressed`, true);
      });
    }
  }

  // Domain 4: Concerns and messaging
  const d4 = raw.domains.concernsAndMessaging;
  if (d4 !== undefined && c.expectObject(d4, "$.domains.concernsAndMessaging", ["concerns"])) {
    if (c.expectArray(d4.concerns, "$.domains.concernsAndMessaging.concerns", { min: 1, max: 30 })) {
      d4.concerns.forEach((con, i) => {
        const p = `$.domains.concernsAndMessaging.concerns[${i}]`;
        if (!c.expectObject(con, p, [
          "key", "academyKey", "kind", "title", "state", "createdByStaffKey", "createdAt",
          "participantStaffKeys", "mutedStaffKeys", "linkedRecords", "messages",
        ])) return;
        c.expectLogicalKey(con.key, `${p}.key`, "concern:");
        c.expectLogicalKey(con.academyKey, `${p}.academyKey`, "academy:");
        c.expectEnum(con.kind, `${p}.kind`, CONCERN_KINDS);
        c.expectString(con.title, `${p}.title`, { min: 2, max: 120 });
        c.expectEnum(con.state, `${p}.state`, CONCERN_STATES);
        c.expectLogicalKey(con.createdByStaffKey, `${p}.createdByStaffKey`, "staff:");
        c.expectTimeSpec(con.createdAt, `${p}.createdAt`);
        if (c.expectArray(con.participantStaffKeys, `${p}.participantStaffKeys`, { min: 2, max: 20 })) {
          con.participantStaffKeys.forEach((sk, j) => c.expectLogicalKey(sk, `${p}.participantStaffKeys[${j}]`, "staff:"));
        }
        if (c.expectArray(con.mutedStaffKeys, `${p}.mutedStaffKeys`, { min: 0, max: 20 })) {
          con.mutedStaffKeys.forEach((sk, j) => c.expectLogicalKey(sk, `${p}.mutedStaffKeys[${j}]`, "staff:"));
        }
        if (c.expectArray(con.linkedRecords, `${p}.linkedRecords`, { min: 0, max: 10 })) {
          con.linkedRecords.forEach((lr, j) => {
            const lp = `${p}.linkedRecords[${j}]`;
            if (!c.expectObject(lr, lp, ["kind", "targetKey", "academyKey"])) return;
            c.expectEnum(lr.kind, `${lp}.kind`, CONCERN_RECORD_KINDS);
            c.expectLogicalKey(lr.targetKey, `${lp}.targetKey`);
            c.expectLogicalKey(lr.academyKey, `${lp}.academyKey`, "academy:");
          });
        }
        if (c.expectArray(con.messages, `${p}.messages`, { min: 1, max: 30 })) {
          con.messages.forEach((m, j) => {
            const mp = `${p}.messages[${j}]`;
            if (!c.expectObject(m, mp, ["key", "seq", "senderStaffKey", "sentAt", "textSlotKey", "topicHint", "attachedRecords", "reactions"])) return;
            c.expectLogicalKey(m.key, `${mp}.key`, "concern-msg:");
            c.expectInt(m.seq, `${mp}.seq`, { min: 1, max: 100 });
            c.expectLogicalKey(m.senderStaffKey, `${mp}.senderStaffKey`, "staff:");
            c.expectTimeSpec(m.sentAt, `${mp}.sentAt`);
            c.expectLogicalKey(m.textSlotKey, `${mp}.textSlotKey`, "concern:");
            c.expectString(m.topicHint, `${mp}.topicHint`, { min: 3, max: 160 });
            if (c.expectArray(m.attachedRecords, `${mp}.attachedRecords`, { min: 0, max: 10 })) {
              m.attachedRecords.forEach((ar, k) => {
                const ap = `${mp}.attachedRecords[${k}]`;
                if (!c.expectObject(ar, ap, ["kind", "targetKey", "academyKey"])) return;
                c.expectEnum(ar.kind, `${ap}.kind`, CONCERN_RECORD_KINDS);
                c.expectLogicalKey(ar.targetKey, `${ap}.targetKey`);
                c.expectLogicalKey(ar.academyKey, `${ap}.academyKey`, "academy:");
              });
            }
            if (c.expectArray(m.reactions, `${mp}.reactions`, { min: 0, max: 10 })) {
              m.reactions.forEach((r, k) => {
                const rp = `${mp}.reactions[${k}]`;
                if (!c.expectObject(r, rp, ["staffKey", "emoji"])) return;
                c.expectLogicalKey(r.staffKey, `${rp}.staffKey`, "staff:");
                c.expectString(r.emoji, `${rp}.emoji`, { min: 1, max: 16 });
              });
            }
          });
        }
      });
    }
  }

  // Domain 5: Question bank and online exams
  const d5 = raw.domains.questionBankAndOnlineExams;
  if (d5 !== undefined && c.expectObject(d5, "$.domains.questionBankAndOnlineExams", [
    "labels", "collections", "questions", "onlineExams",
  ])) {
    if (c.expectArray(d5.labels, "$.domains.questionBankAndOnlineExams.labels", { min: 1, max: 20 })) {
      d5.labels.forEach((l, i) => {
        const p = `$.domains.questionBankAndOnlineExams.labels[${i}]`;
        if (!c.expectObject(l, p, ["key", "academyKey", "name", "color"])) return;
        c.expectLogicalKey(l.key, `${p}.key`, "qb-label:");
        c.expectLogicalKey(l.academyKey, `${p}.academyKey`, "academy:");
        c.expectString(l.name, `${p}.name`, { min: 1, max: 60 });
        c.expectEnum(l.color, `${p}.color`, new Set(["blue", "green", "amber", "red", "purple", "slate"]));
      });
    }
    if (c.expectArray(d5.collections, "$.domains.questionBankAndOnlineExams.collections", { min: 1, max: 20 })) {
      d5.collections.forEach((col, i) => {
        const p = `$.domains.questionBankAndOnlineExams.collections[${i}]`;
        if (!c.expectObject(col, p, ["key", "academyKey", "kind", "name", "parentKey", "firstPage", "lastPage", "createdByStaffKey"])) return;
        c.expectLogicalKey(col.key, `${p}.key`, "qb-col:");
        c.expectLogicalKey(col.academyKey, `${p}.academyKey`, "academy:");
        c.expectEnum(col.kind, `${p}.kind`, QB_COLLECTION_KINDS);
        c.expectString(col.name, `${p}.name`, { min: 1, max: 120 });
        if (col.parentKey !== null) c.expectLogicalKey(col.parentKey, `${p}.parentKey`, "qb-col:");
        if (col.kind === "source_section") {
          c.expectInt(col.firstPage, `${p}.firstPage`, { min: 1, max: 1000 });
          c.expectInt(col.lastPage, `${p}.lastPage`, { min: 1, max: 1000 });
        } else {
          if (col.parentKey !== null) c.push(`${p}.parentKey`, "invalid_parent", "only source_section may set parentKey");
        }
        c.expectLogicalKey(col.createdByStaffKey, `${p}.createdByStaffKey`, "staff:");
      });
    }
    if (c.expectArray(d5.questions, "$.domains.questionBankAndOnlineExams.questions", { min: 1, max: 60 })) {
      d5.questions.forEach((q, i) => {
        const p = `$.domains.questionBankAndOnlineExams.questions[${i}]`;
        if (!c.expectObject(q, p, [
          "key", "academyKey", "levelKey", "lessonKey", "kind", "prompt", "choices", "correctChoice",
          "modelAnswer", "maxScore", "collectionKeys", "labelKeys", "linkedExamKey", "createdByStaffKey",
        ])) return;
        c.expectLogicalKey(q.key, `${p}.key`, "qb-q:");
        c.expectLogicalKey(q.academyKey, `${p}.academyKey`, "academy:");
        c.expectEnum(q.levelKey, `${p}.levelKey`, LEVEL_KEYS);
        if (q.lessonKey !== null) c.expectLogicalKey(q.lessonKey, `${p}.lessonKey`, "lesson:");
        c.expectEnum(q.kind, `${p}.kind`, QB_QUESTION_KINDS);
        c.expectString(q.prompt, `${p}.prompt`, { min: 5, max: 2000 });
        if (q.kind === "multiple_choice") {
          if (c.expectArray(q.choices, `${p}.choices`, { min: 2, max: 6 })) {
            q.choices.forEach((ch, j) => c.expectString(ch, `${p}.choices[${j}]`, { min: 1, max: 300 }));
            if (new Set(q.choices).size !== q.choices.length) c.push(`${p}.choices`, "duplicate_choice", "choices must be distinct");
          }
          c.expectString(q.correctChoice, `${p}.correctChoice`, { min: 1, max: 1, pattern: /^[A-F]$/ });
        } else {
          if (q.choices !== null) c.push(`${p}.choices`, "invalid_choices", "written_work questions must have choices: null");
          if (q.correctChoice !== null) c.push(`${p}.correctChoice`, "invalid_correct_choice", "written_work questions must have correctChoice: null");
        }
        c.expectString(q.modelAnswer, `${p}.modelAnswer`, { min: 1, max: 2000 });
        c.expectNumber(q.maxScore, `${p}.maxScore`, { min: 1, max: 100 });
        if (c.expectArray(q.collectionKeys, `${p}.collectionKeys`, { min: 1, max: 10 })) {
          q.collectionKeys.forEach((ck, j) => c.expectLogicalKey(ck, `${p}.collectionKeys[${j}]`, "qb-col:"));
        }
        if (c.expectArray(q.labelKeys, `${p}.labelKeys`, { min: 0, max: 10 })) {
          q.labelKeys.forEach((lk, j) => c.expectLogicalKey(lk, `${p}.labelKeys[${j}]`, "qb-label:"));
        }
        if (q.linkedExamKey !== null) c.expectLogicalKey(q.linkedExamKey, `${p}.linkedExamKey`, "exam:");
        c.expectLogicalKey(q.createdByStaffKey, `${p}.createdByStaffKey`, "staff:");
      });
    }
    if (c.expectArray(d5.onlineExams, "$.domains.questionBankAndOnlineExams.onlineExams", { min: 1, max: 20 })) {
      d5.onlineExams.forEach((ex, i) => {
        const p = `$.domains.questionBankAndOnlineExams.onlineExams[${i}]`;
        if (!c.expectObject(ex, p, [
          "key", "academyKey", "levelKey", "mode", "timerMinutes", "opensAt", "durationMinutes",
          "questionKeys", "attempts",
        ])) return;
        c.expectLogicalKey(ex.key, `${p}.key`, "exam:");
        c.expectLogicalKey(ex.academyKey, `${p}.academyKey`, "academy:");
        c.expectEnum(ex.levelKey, `${p}.levelKey`, LEVEL_KEYS);
        c.expectEnum(ex.mode, `${p}.mode`, EXAM_MODES);
        c.expectInt(ex.timerMinutes, `${p}.timerMinutes`, { min: 10, max: 240 });
        c.expectTimeSpec(ex.opensAt, `${p}.opensAt`);
        c.expectInt(ex.durationMinutes, `${p}.durationMinutes`, { min: 60, max: 10080 });
        if (c.expectArray(ex.questionKeys, `${p}.questionKeys`, { min: 1, max: 50 })) {
          ex.questionKeys.forEach((qk, j) => c.expectLogicalKey(qk, `${p}.questionKeys[${j}]`, "qb-q:"));
        }
        if (c.expectArray(ex.attempts, `${p}.attempts`, { min: 0, max: 30 })) {
          ex.attempts.forEach((at, j) => {
            const ap = `${p}.attempts[${j}]`;
            if (!c.expectObject(at, ap, ["key", "studentKey", "state", "departureCount", "gradedByStaffKey"])) return;
            c.expectLogicalKey(at.key, `${ap}.key`, "exam-attempt:");
            c.expectLogicalKey(at.studentKey, `${ap}.studentKey`, "student:");
            c.expectEnum(at.state, `${ap}.state`, EXAM_WORK_STATES);
            c.expectInt(at.departureCount, `${ap}.departureCount`, { min: 0, max: 10 });
            if (at.gradedByStaffKey !== null) c.expectLogicalKey(at.gradedByStaffKey, `${ap}.gradedByStaffKey`, "staff:");
          });
        }
      });
    }
  }

  // Domain 6: Payments and entitlements (Edra coupon batches, redemptions, and entitlement grant chains)
  const d6 = raw.domains.paymentsAndEntitlements;
  if (d6 !== undefined && c.expectObject(d6, "$.domains.paymentsAndEntitlements", [
    "couponTypes", "couponBatches", "coupons", "redemptions", "entitlementChains",
  ])) {
    if (c.expectArray(d6.couponTypes, "$.domains.paymentsAndEntitlements.couponTypes", { min: 1, max: 20 })) {
      d6.couponTypes.forEach((ct, i) => {
        const p = `$.domains.paymentsAndEntitlements.couponTypes[${i}]`;
        if (!c.expectObject(ct, p, ["key", "academyKey", "levelKey", "name", "createdByStaffKey"])) return;
        c.expectLogicalKey(ct.key, `${p}.key`, "coupon-type:");
        c.expectLogicalKey(ct.academyKey, `${p}.academyKey`, "academy:");
        c.expectEnum(ct.levelKey, `${p}.levelKey`, LEVEL_KEYS);
        c.expectString(ct.name, `${p}.name`, { min: 1, max: 80 });
        c.expectLogicalKey(ct.createdByStaffKey, `${p}.createdByStaffKey`, "staff:");
      });
    }
    if (c.expectArray(d6.couponBatches, "$.domains.paymentsAndEntitlements.couponBatches", { min: 1, max: 20 })) {
      d6.couponBatches.forEach((cb, i) => {
        const p = `$.domains.paymentsAndEntitlements.couponBatches[${i}]`;
        if (!c.expectObject(cb, p, ["key", "academyKey", "typeKey", "quantity", "createdByStaffKey", "createdAt"])) return;
        c.expectLogicalKey(cb.key, `${p}.key`, "coupon-batch:");
        c.expectLogicalKey(cb.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(cb.typeKey, `${p}.typeKey`, "coupon-type:");
        c.expectInt(cb.quantity, `${p}.quantity`, { min: 1, max: 1000 });
        c.expectLogicalKey(cb.createdByStaffKey, `${p}.createdByStaffKey`, "staff:");
        c.expectTimeSpec(cb.createdAt, `${p}.createdAt`);
      });
    }
    if (c.expectArray(d6.coupons, "$.domains.paymentsAndEntitlements.coupons", { min: 1, max: 50 })) {
      d6.coupons.forEach((cp, i) => {
        const p = `$.domains.paymentsAndEntitlements.coupons[${i}]`;
        if (!c.expectObject(cp, p, ["key", "academyKey", "batchKey", "code", "state", "revokedByStaffKey", "revokedAt"])) return;
        c.expectLogicalKey(cp.key, `${p}.key`, "coupon:");
        c.expectLogicalKey(cp.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(cp.batchKey, `${p}.batchKey`, "coupon-batch:");
        c.expectString(cp.code, `${p}.code`, { min: 8, max: 8, pattern: COUPON_CODE_PATTERN });
        c.expectEnum(cp.state, `${p}.state`, COUPON_STATES);
        if (cp.revokedByStaffKey !== null) c.expectLogicalKey(cp.revokedByStaffKey, `${p}.revokedByStaffKey`, "staff:");
        if (cp.revokedAt !== null) c.expectTimeSpec(cp.revokedAt, `${p}.revokedAt`);
      });
    }
    if (c.expectArray(d6.redemptions, "$.domains.paymentsAndEntitlements.redemptions", { min: 1, max: 30 })) {
      d6.redemptions.forEach((rd, i) => {
        const p = `$.domains.paymentsAndEntitlements.redemptions[${i}]`;
        if (!c.expectObject(rd, p, ["key", "academyKey", "couponKey", "studentKey", "lessonKey", "redeemedAt", "grantDurationDays"])) return;
        c.expectLogicalKey(rd.key, `${p}.key`, "redemption:");
        c.expectLogicalKey(rd.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(rd.couponKey, `${p}.couponKey`, "coupon:");
        c.expectLogicalKey(rd.studentKey, `${p}.studentKey`, "student:");
        c.expectLogicalKey(rd.lessonKey, `${p}.lessonKey`, "lesson:");
        c.expectTimeSpec(rd.redeemedAt, `${p}.redeemedAt`);
        c.expectInt(rd.grantDurationDays, `${p}.grantDurationDays`, { min: 1, max: 365 });
      });
    }
    if (c.expectArray(d6.entitlementChains, "$.domains.paymentsAndEntitlements.entitlementChains", { min: 1, max: 20 })) {
      d6.entitlementChains.forEach((ch, i) => {
        const p = `$.domains.paymentsAndEntitlements.entitlementChains[${i}]`;
        if (!c.expectObject(ch, p, ["key", "academyKey", "studentKey", "lessonKey", "steps"])) return;
        c.expectLogicalKey(ch.key, `${p}.key`, "entitlement-chain:");
        c.expectLogicalKey(ch.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(ch.studentKey, `${p}.studentKey`, "student:");
        c.expectLogicalKey(ch.lessonKey, `${p}.lessonKey`, "lesson:");
        if (c.expectArray(ch.steps, `${p}.steps`, { min: 2, max: 5 })) {
          ch.steps.forEach((st, j) => {
            const sp = `${p}.steps[${j}]`;
            if (!c.expectObject(st, sp, ["grantKey", "kind", "actorStaffKey", "startsAt", "durationDays", "revokedAt"])) return;
            c.expectLogicalKey(st.grantKey, `${sp}.grantKey`, "grant:");
            c.expectEnum(st.kind, `${sp}.kind`, GRANT_KINDS);
            c.expectLogicalKey(st.actorStaffKey, `${sp}.actorStaffKey`, "staff:");
            c.expectTimeSpec(st.startsAt, `${sp}.startsAt`);
            c.expectInt(st.durationDays, `${sp}.durationDays`, { min: 1, max: 365 });
            if (st.revokedAt !== null) c.expectTimeSpec(st.revokedAt, `${sp}.revokedAt`);
          });
        }
      });
    }
  }

  // Domain 7: Lifecycle edge cases
  const d7 = raw.domains.lifecycleEdgeCases;
  if (d7 !== undefined && c.expectObject(d7, "$.domains.lifecycleEdgeCases", [
    "lateJoinerPolicy", "suspensionEvents", "archivedStudents", "replacementAttendance",
    "resultCorrections", "academicNotes", "lessonLifecycleStates", "assignmentWorkOverrides",
  ])) {
    if (c.expectObject(d7.lateJoinerPolicy, "$.domains.lifecycleEdgeCases.lateJoinerPolicy", ["studentKey", "forbidPreEnrollmentAbsence", "forbidPreEnrollmentMissingWork"])) {
      c.expectLogicalKey(d7.lateJoinerPolicy.studentKey, "$.domains.lifecycleEdgeCases.lateJoinerPolicy.studentKey", "student:");
      c.expectBool(d7.lateJoinerPolicy.forbidPreEnrollmentAbsence, "$.domains.lifecycleEdgeCases.lateJoinerPolicy.forbidPreEnrollmentAbsence", true);
      c.expectBool(d7.lateJoinerPolicy.forbidPreEnrollmentMissingWork, "$.domains.lifecycleEdgeCases.lateJoinerPolicy.forbidPreEnrollmentMissingWork", true);
    }
    if (c.expectArray(d7.suspensionEvents, "$.domains.lifecycleEdgeCases.suspensionEvents", { min: 1, max: 20 })) {
      d7.suspensionEvents.forEach((ev, i) => {
        const p = `$.domains.lifecycleEdgeCases.suspensionEvents[${i}]`;
        if (!c.expectObject(ev, p, ["key", "academyKey", "studentKey", "revision", "action", "actorStaffKey", "occurredAt", "reason"])) return;
        c.expectLogicalKey(ev.key, `${p}.key`, "suspension:");
        c.expectLogicalKey(ev.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(ev.studentKey, `${p}.studentKey`, "student:");
        c.expectInt(ev.revision, `${p}.revision`, { min: 1, max: 50 });
        c.expectEnum(ev.action, `${p}.action`, SUSPENSION_ACTIONS);
        c.expectLogicalKey(ev.actorStaffKey, `${p}.actorStaffKey`, "staff:");
        c.expectTimeSpec(ev.occurredAt, `${p}.occurredAt`);
        c.expectString(ev.reason, `${p}.reason`, { min: 1, max: 500 });
      });
    }
    if (c.expectArray(d7.archivedStudents, "$.domains.lifecycleEdgeCases.archivedStudents", { min: 1, max: 10 })) {
      d7.archivedStudents.forEach((ar, i) => {
        const p = `$.domains.lifecycleEdgeCases.archivedStudents[${i}]`;
        if (!c.expectObject(ar, p, ["key", "academyKey", "studentKey", "archivedByStaffKey", "archivedAt", "preservesOfficialHistory"])) return;
        c.expectLogicalKey(ar.key, `${p}.key`, "archive-student:");
        c.expectLogicalKey(ar.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(ar.studentKey, `${p}.studentKey`, "student:");
        c.expectLogicalKey(ar.archivedByStaffKey, `${p}.archivedByStaffKey`, "staff:");
        c.expectTimeSpec(ar.archivedAt, `${p}.archivedAt`);
        c.expectBool(ar.preservesOfficialHistory, `${p}.preservesOfficialHistory`, true);
      });
    }
    if (c.expectObject(d7.replacementAttendance, "$.domains.lifecycleEdgeCases.replacementAttendance", ["requireUnexpectedOrigin", "requireTaughtSameLesson"])) {
      c.expectBool(d7.replacementAttendance.requireUnexpectedOrigin, "$.domains.lifecycleEdgeCases.replacementAttendance.requireUnexpectedOrigin", true);
      c.expectBool(d7.replacementAttendance.requireTaughtSameLesson, "$.domains.lifecycleEdgeCases.replacementAttendance.requireTaughtSameLesson", true);
    }
    if (c.expectArray(d7.resultCorrections, "$.domains.lifecycleEdgeCases.resultCorrections", { min: 1, max: 20 })) {
      d7.resultCorrections.forEach((rc, i) => {
        const p = `$.domains.lifecycleEdgeCases.resultCorrections[${i}]`;
        if (!c.expectObject(rc, p, ["key", "academyKey", "assessmentKind", "studentKey", "correctedByStaffKey", "correctedAt", "deltaScore", "reason"])) return;
        c.expectLogicalKey(rc.key, `${p}.key`, "correction:");
        c.expectLogicalKey(rc.academyKey, `${p}.academyKey`, "academy:");
        c.expectEnum(rc.assessmentKind, `${p}.assessmentKind`, new Set(["assignment", "exam"]));
        c.expectLogicalKey(rc.studentKey, `${p}.studentKey`, "student:");
        c.expectLogicalKey(rc.correctedByStaffKey, `${p}.correctedByStaffKey`, "staff:");
        c.expectTimeSpec(rc.correctedAt, `${p}.correctedAt`);
        c.expectNumber(rc.deltaScore, `${p}.deltaScore`, { min: -50, max: 50 });
        c.expectString(rc.reason, `${p}.reason`, { min: 3, max: 300 });
      });
    }
    if (c.expectArray(d7.academicNotes, "$.domains.lifecycleEdgeCases.academicNotes", { min: 1, max: 30 })) {
      d7.academicNotes.forEach((nt, i) => {
        const p = `$.domains.lifecycleEdgeCases.academicNotes[${i}]`;
        if (!c.expectObject(nt, p, [
          "key", "academyKey", "studentKey", "authorStaffKey", "studentVisible", "parentVisible",
          "deleted", "recordedAt", "textSlotKey", "topicHint",
        ])) return;
        c.expectLogicalKey(nt.key, `${p}.key`, "note:");
        c.expectLogicalKey(nt.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(nt.studentKey, `${p}.studentKey`, "student:");
        c.expectLogicalKey(nt.authorStaffKey, `${p}.authorStaffKey`, "staff:");
        c.expectBool(nt.studentVisible, `${p}.studentVisible`);
        c.expectBool(nt.parentVisible, `${p}.parentVisible`);
        c.expectBool(nt.deleted, `${p}.deleted`);
        c.expectTimeSpec(nt.recordedAt, `${p}.recordedAt`);
        c.expectLogicalKey(nt.textSlotKey, `${p}.textSlotKey`, "note:");
        c.expectString(nt.topicHint, `${p}.topicHint`, { min: 3, max: 160 });
      });
    }
    if (c.expectArray(d7.lessonLifecycleStates, "$.domains.lifecycleEdgeCases.lessonLifecycleStates", { min: 3, max: 10 })) {
      d7.lessonLifecycleStates.forEach((st, i) => c.expectEnum(st, `$.domains.lifecycleEdgeCases.lessonLifecycleStates[${i}]`, LESSON_STATES));
    }
    if (c.expectArray(d7.assignmentWorkOverrides, "$.domains.lifecycleEdgeCases.assignmentWorkOverrides", { min: 1, max: 20 })) {
      d7.assignmentWorkOverrides.forEach((ov, i) => {
        const p = `$.domains.lifecycleEdgeCases.assignmentWorkOverrides[${i}]`;
        if (!c.expectObject(ov, p, ["key", "academyKey", "studentKey", "status", "recordedByStaffKey", "occurredAt"])) return;
        c.expectLogicalKey(ov.key, `${p}.key`, "work-override:");
        c.expectLogicalKey(ov.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(ov.studentKey, `${p}.studentKey`, "student:");
        c.expectEnum(ov.status, `${p}.status`, ASSIGNMENT_WORK_STATES);
        c.expectLogicalKey(ov.recordedByStaffKey, `${p}.recordedByStaffKey`, "staff:");
        c.expectTimeSpec(ov.occurredAt, `${p}.occurredAt`);
      });
    }
  }

  // Domain 8: Staff roles and workflows
  const d8 = raw.domains.staffRolesAndWorkflows;
  if (d8 !== undefined && c.expectObject(d8, "$.domains.staffRolesAndWorkflows", [
    "roleAssignments", "suspendedStaff", "invitations", "workflowChecks", "enforceSingleAcademyStaff",
  ])) {
    c.expectBool(d8.enforceSingleAcademyStaff, "$.domains.staffRolesAndWorkflows.enforceSingleAcademyStaff", true);
    if (c.expectArray(d8.roleAssignments, "$.domains.staffRolesAndWorkflows.roleAssignments", { min: 4, max: 20 })) {
      d8.roleAssignments.forEach((ra, i) => {
        const p = `$.domains.staffRolesAndWorkflows.roleAssignments[${i}]`;
        if (!c.expectObject(ra, p, ["staffKey", "academyKey", "role"])) return;
        c.expectLogicalKey(ra.staffKey, `${p}.staffKey`, "staff:");
        c.expectLogicalKey(ra.academyKey, `${p}.academyKey`, "academy:");
        c.expectEnum(ra.role, `${p}.role`, STAFF_ROLES);
      });
    }
    if (c.expectArray(d8.suspendedStaff, "$.domains.staffRolesAndWorkflows.suspendedStaff", { min: 0, max: 10 })) {
      d8.suspendedStaff.forEach((ss, i) => {
        const p = `$.domains.staffRolesAndWorkflows.suspendedStaff[${i}]`;
        if (!c.expectObject(ss, p, ["staffKey", "academyKey", "suspendedByStaffKey", "suspendedAt", "reason"])) return;
        c.expectLogicalKey(ss.staffKey, `${p}.staffKey`, "staff:");
        c.expectLogicalKey(ss.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(ss.suspendedByStaffKey, `${p}.suspendedByStaffKey`, "staff:");
        c.expectTimeSpec(ss.suspendedAt, `${p}.suspendedAt`);
        c.expectString(ss.reason, `${p}.reason`, { min: 3, max: 200 });
      });
    }
    if (c.expectArray(d8.invitations, "$.domains.staffRolesAndWorkflows.invitations", { min: 1, max: 20 })) {
      d8.invitations.forEach((inv, i) => {
        const p = `$.domains.staffRolesAndWorkflows.invitations[${i}]`;
        if (!c.expectObject(inv, p, ["key", "academyKey", "role", "status", "createdByStaffKey", "createdAt", "expiresInDays"])) return;
        c.expectLogicalKey(inv.key, `${p}.key`, "staff-invite:");
        c.expectLogicalKey(inv.academyKey, `${p}.academyKey`, "academy:");
        c.expectEnum(inv.role, `${p}.role`, new Set(["admin", "instructor"]));
        c.expectEnum(inv.status, `${p}.status`, INVITATION_STATUSES);
        c.expectLogicalKey(inv.createdByStaffKey, `${p}.createdByStaffKey`, "staff:");
        c.expectTimeSpec(inv.createdAt, `${p}.createdAt`);
        c.expectInt(inv.expiresInDays, `${p}.expiresInDays`, { min: 1, max: 30 });
      });
    }
    if (c.expectArray(d8.workflowChecks, "$.domains.staffRolesAndWorkflows.workflowChecks", { min: 1, max: 30 })) {
      d8.workflowChecks.forEach((wc, i) => {
        const p = `$.domains.staffRolesAndWorkflows.workflowChecks[${i}]`;
        if (!c.expectObject(wc, p, ["key", "academyKey", "actorStaffKey", "action", "expectedAllowed"])) return;
        c.expectLogicalKey(wc.key, `${p}.key`, "workflow:");
        c.expectLogicalKey(wc.academyKey, `${p}.academyKey`, "academy:");
        c.expectLogicalKey(wc.actorStaffKey, `${p}.actorStaffKey`, "staff:");
        c.expectEnum(wc.action, `${p}.action`, new Set([
          "announcement.publish_academy", "announcement.publish_scoped_group", "announcement.publish_out_of_scope_group",
          "announcement.manage_scope", "concern.manage_formal_links", "staff.invite", "student.suspend", "marks.grade",
        ]));
        c.expectBool(wc.expectedAllowed, `${p}.expectedAllowed`);
      });
    }
  }

  return { valid: c.errors.length === 0, errors: c.errors };
}

/**
 * Validates a bounded V9 contextual text payload JSON (produced either by offline fallback templates or by the
 * AI text-backfill generator). Strictly rejects any structural fields, unknown/missing slots, raw UUIDs, phones,
 * emails, secrets, or injection payloads.
 */
export function validateV9TextPayload(raw, expectedSlots = null) {
  const c = createCollector();
  if (!c.expectObject(raw, "$", ["schema", "schemaVersion", "fixtureKey", "horizon", "provenance", "slots"])) {
    return { valid: false, errors: c.errors };
  }
  if (raw.schema !== V9_TEXT_PAYLOAD_SCHEMA) c.push("$.schema", "invalid_schema", `expected "${V9_TEXT_PAYLOAD_SCHEMA}"`);
  if (raw.schemaVersion !== V9_TEXT_PAYLOAD_SCHEMA_VERSION) {
    c.push("$.schemaVersion", "invalid_schema_version", `expected ${V9_TEXT_PAYLOAD_SCHEMA_VERSION}`);
  }
  c.expectLogicalKey(raw.fixtureKey, "$.fixtureKey");

  if (raw.horizon !== undefined && c.expectObject(raw.horizon, "$.horizon", ["referenceDate", "historyThroughDate", "timezone", "source"])) {
    if (!isCalendarDate(raw.horizon.referenceDate)) c.push("$.horizon.referenceDate", "invalid_date", "expected YYYY-MM-DD");
    if (raw.horizon.historyThroughDate !== undefined && !isCalendarDate(raw.horizon.historyThroughDate)) {
      c.push("$.horizon.historyThroughDate", "invalid_date", "expected YYYY-MM-DD");
    }
    if (raw.horizon.timezone !== undefined) c.expectString(raw.horizon.timezone, "$.horizon.timezone", { min: 3, max: 60 });
    if (raw.horizon.source !== undefined) c.expectEnum(raw.horizon.source, "$.horizon.source", new Set(["execution_clock", "explicit"]));
  }

  if (raw.provenance !== undefined && c.expectObject(raw.provenance, "$.provenance", ["mode", "model"])) {
    c.expectEnum(raw.provenance.mode, "$.provenance.mode", new Set(["offline", "model"]));
    if (raw.provenance.model !== null) c.expectString(raw.provenance.model, "$.provenance.model", { min: 2, max: 80 });
  }

  const seenSlots = new Set();
  const bySlotKey = new Map();
  if (c.expectArray(raw.slots, "$.slots", { min: 1, max: 200 })) {
    raw.slots.forEach((slot, i) => {
      const p = `$.slots[${i}]`;
      if (!isPlainObject(slot)) {
        c.push(p, "invalid_type", "expected a slot object");
        return;
      }
      const allowed = slot.kind === "announcement_body"
        ? ["slotKey", "kind", "title", "text", "correctionTitle", "correctionBody"]
        : ["slotKey", "kind", "text"];
      for (const key of Object.keys(slot)) {
        if (!allowed.includes(key)) {
          c.push(`${p}.${key}`, "forbidden_structural_field", `field "${key}" is not allowed in a bounded text payload`);
        }
      }
      c.expectLogicalKey(slot.slotKey, `${p}.slotKey`);
      c.expectEnum(slot.kind, `${p}.kind`, new Set(V9_TEXT_SLOT_KINDS));
      if (typeof slot.slotKey === "string") {
        if (seenSlots.has(slot.slotKey)) c.push(`${p}.slotKey`, "duplicate_slot", `duplicate slotKey "${slot.slotKey}"`);
        seenSlots.add(slot.slotKey);
        bySlotKey.set(slot.slotKey, slot);
      }

      const maxLen = slot.kind === "concern_message"
        ? TEXT_LIMITS.concernMessage
        : slot.kind === "academic_note"
          ? TEXT_LIMITS.academicNote
          : TEXT_LIMITS.announcementBody;
      if (c.expectString(slot.text, `${p}.text`, { min: 1, max: maxLen })) {
        for (const issue of checkTextSafety(slot.text, `${p}.text`)) c.errors.push(issue);
      }

      if (slot.kind === "announcement_body") {
        if (c.expectString(slot.title, `${p}.title`, { min: 1, max: TEXT_LIMITS.announcementTitle })) {
          for (const issue of checkTextSafety(slot.title, `${p}.title`)) c.errors.push(issue);
        }
        if (slot.correctionTitle !== undefined && slot.correctionTitle !== null) {
          if (c.expectString(slot.correctionTitle, `${p}.correctionTitle`, { min: 1, max: TEXT_LIMITS.announcementTitle })) {
            for (const issue of checkTextSafety(slot.correctionTitle, `${p}.correctionTitle`)) c.errors.push(issue);
          }
        }
        if (slot.correctionBody !== undefined && slot.correctionBody !== null) {
          if (c.expectString(slot.correctionBody, `${p}.correctionBody`, { min: 1, max: TEXT_LIMITS.announcementBody })) {
            for (const issue of checkTextSafety(slot.correctionBody, `${p}.correctionBody`)) c.errors.push(issue);
          }
        }
      }
    });
  }

  if (Array.isArray(expectedSlots)) {
    const expectedMap = new Map(expectedSlots.map((slot) => [slot.slotKey, slot]));
    for (const expected of expectedSlots) {
      const actual = bySlotKey.get(expected.slotKey);
      if (!actual) {
        c.push("$.slots", "missing_slot", `missing required text slot "${expected.slotKey}" (${expected.kind})`);
        continue;
      }
      if (actual.kind !== expected.kind) {
        c.push(`$.slots[${expected.slotKey}].kind`, "slot_kind_mismatch", `expected kind "${expected.kind}", got "${actual.kind}"`);
      }
      if (expected.expectsCorrection) {
        if (!actual.correctionTitle) c.push(`$.slots[${expected.slotKey}].correctionTitle`, "missing_correction", "expected correctionTitle for corrected announcement");
        if (!actual.correctionBody) c.push(`$.slots[${expected.slotKey}].correctionBody`, "missing_correction", "expected correctionBody for corrected announcement");
      }
    }
    for (const slotKey of seenSlots) {
      if (!expectedMap.has(slotKey)) {
        c.push(`$.slots[${slotKey}]`, "unexpected_slot", `slotKey "${slotKey}" does not exist in the deterministic fixture`);
      }
    }
  }

  return { valid: c.errors.length === 0, errors: c.errors };
}
