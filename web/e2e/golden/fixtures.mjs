// Synthetic, deterministic data for the golden-path suite. Nothing here reaches a real database.
// Each handler re-checks the caller's membership the way RLS and the database functions do, so a
// cross-academy request returns nothing (tables) or a permission error (functions).
export const ACADEMIES = [
  { id: "00000000-0000-4000-8000-0000000000a1", name: "Alpha Academy", slug: "alpha-academy", icon: "school" },
  { id: "00000000-0000-4000-8000-0000000000b2", name: "Beta Academy", slug: "beta-academy", icon: "book" },
  // The staff user has no membership here: it exists only to prove cross-academy refusal.
  { id: "00000000-0000-4000-8000-0000000000c3", name: "Gamma Academy", slug: "gamma-academy", icon: "school" },
];
export const USERS = [
  { id: "00000000-0000-4000-8000-000000000001", phone: "201000000001", password: "golden-password", name: "Golden Owner" },
  { id: "00000000-0000-4000-8000-000000000002", phone: "201000000002", password: "student-password", name: "Amira Hassan" },
];
export const [OWNER] = USERS;
const [ALPHA, BETA] = ACADEMIES;
const MEMBERSHIPS = [
  { academy_id: ALPHA.id, user_id: OWNER.id, role: "owner", suspended_at: null },
  { academy_id: BETA.id, user_id: OWNER.id, role: "owner", suspended_at: null },
];
const STUDENT_ACADEMIES = [
  { id: ALPHA.id, name: ALPHA.name, slug: ALPHA.slug, access: "active", participationType: "in_person" },
  { id: BETA.id, name: BETA.name, slug: BETA.slug, access: "active", participationType: "online_only" },
];
const academyOf = (id) => ACADEMIES.find((academy) => academy.id === id);
const member = (user, academyId) => Boolean(user && MEMBERSHIPS.some((row) => row.user_id === user.id && row.academy_id === academyId && !row.suspended_at));
const scoped = (rows) => ({ user }) => rows.filter((row) => member(user, row.academy_id));
/** A PostgREST error the stand-in returns as-is, like a database function's RAISE. */
const BENTO_BODIES = [
  "Today's Physics class moves to Room 4.",
  "Exam week starts on Sunday.\n\nRevise chapters 3 to 5 and bring a calculator. The exam lasts two hours and starts at 9 AM sharp; latecomers wait outside until the first break.",
  "Parents are invited on Thursday at 6 PM.",
  "The library is open late all week.\n\nUse the quiet room for group revision and keep phones on silent.",
  "Welcome back! Classes resume this week with the usual timetable.",
];
const BENTO_ANNOUNCEMENTS = BENTO_BODIES.map((body, index) => ({
  id: `50000000-0000-4000-8000-00000000000${index + 1}`, state: index === 4 ? "withdrawn" : "published", mode: "students", delivery: "both",
  title: ["Room change", "Exam week", "Parent meeting", "Library hours", "Welcome back"][index], body, version: 2, revision: 1,
  author: { id: "10000000-0000-4000-8000-000000000001", name: "Mona Hassan", avatarPath: null },
  createdAt: "2026-12-14T08:00:00Z", updatedAt: "2026-12-14T08:00:00Z", scheduledFor: null, publishedAt: `2026-12-1${4 - Math.min(index, 3)}T08:00:00Z`,
  editedAt: null, editedBy: null, withdrawnAt: index === 4 ? "2026-12-14T09:00:00Z" : null, withdrawnBy: index === 4 ? "Mona Hassan" : null,
  failure: null, failedAt: null, targets: [{ kind: "group", id: "20000000-0000-4000-8000-000000000001", label: "Physics B" }],
  records: index === 1 ? [{ kind: "exam", id: "40000000-0000-4000-8000-000000000002", label: "Waves quiz", info: "Grade 10", level: "Grade 10", destination: "40000000-0000-4000-8000-000000000002", assessment: "exam", pending: false }] : [],
  publishOn: null, manages: true, recipients: { students: 3, parents: 3, staff: 0, read: { students: Math.min(index, 3), parents: 1, staff: 0 } },
  received: false, canSeeReactors: true, revisions: [], actions: { edit: false, delete: false, cancelSchedule: false, correct: index !== 4, withdraw: index !== 4, react: false },
  reactions: index % 2 ? [{ emoji: "👍", count: 2 }] : [], myReaction: null, audience: "Physics B", unread: null, sortAt: `2026-12-1${4 - Math.min(index, 3)}T08:00:00Z`,
}));

export class DbError extends Error {
  constructor(status, code, message, hint = null) { super(message); this.status = status; this.body = { code, message, details: null, hint }; }
}
/** Database functions raise for non-members; the stand-in mirrors that with a permission error. */
const guarded = (fn) => (context) => {
  const academyId = context.args?.p_academy_id;
  if (academyId && !member(context.user, academyId)) throw new DbError(403, "42501", "permission denied");
  return fn(context);
};

const LEVELS = [
  { id: "10000000-0000-4000-8000-000000000001", name: "Grade 10" },
  { id: "10000000-0000-4000-8000-000000000002", name: "Grade 11" },
];
const YEARS = ACADEMIES.slice(0, 2).map((academy, index) => ({
  id: `20000000-0000-4000-8000-00000000000${index + 1}`, academy_id: academy.id,
  start_year: 2026, starts_on: "2026-09-01", ends_on: "2027-06-30", closed_at: null,
}));
const ACADEMY_LEVELS = ACADEMIES.slice(0, 2).flatMap((academy) => LEVELS.map((level, index) => ({
  academy_id: academy.id, level_id: level.id, sort_order: index, stopped_at: null,
})));

const STUDENT_NAMES = {
  [ALPHA.id]: [["Amira Hassan", 0], ["Bassem Fawzy", 0], ["Dina Mostafa", 1], ["Omar Khaled", 1], ["Salma Adel", 0]],
  [BETA.id]: [["Youssef Beta-Only", 0]],
};
const SEED_STUDENTS = Object.entries(STUDENT_NAMES).flatMap(([academyId, names], academyIndex) => names.map(([name, level], index) => {
  const n = `${academyIndex}${index}`.padStart(2, "0");
  const year = YEARS.find((entry) => entry.academy_id === academyId);
  return {
    id: `30000000-0000-4000-8000-0000000000${n}`, academy_id: academyId, academic_year_id: year.id,
    academy_student_profile_id: `40000000-0000-4000-8000-0000000000${n}`, full_name: name,
    student_phone: `0101000${n}00`.slice(0, 11), parent_phone: `0122000${n}00`.slice(0, 11),
    level_id: LEVELS[level].id, level_name: LEVELS[level].name, track_id: null, track_name: null,
    primary_group_id: null, group_name: null, participation_type: index % 2 ? "online_only" : "in_person",
    archived_at: null, created_at: "2026-09-02T08:00:00Z", updated_at: "2026-09-02T08:00:00Z", version: 1,
    online_account: "not_connected", manually_suspended: false, suspension_revision: 0, account_name: null,
    label_ids: [], standing: null,
  };
}));

/** Mutable per test: `resetFixtures()` restores the seed before each test. */
export const STUDENTS = [];
export function resetFixtures() { STUDENTS.splice(0, STUDENTS.length, ...SEED_STUDENTS.map((row) => ({ ...row }))); }
resetFixtures();

const digits = (phone) => String(phone ?? "").replace(/\D/g, "").slice(-10);
function createStudent({ args }) {
  if (STUDENTS.some((row) => row.academy_id === args.p_academy_id && digits(row.student_phone) === digits(args.p_student_phone))) {
    throw new DbError(400, "P0001", "duplicate_student_phone");
  }
  const level = LEVELS.find((entry) => entry.id === args.p_level_id);
  if (!level) throw new DbError(400, "P0001", "validation", "level_id");
  const n = String(STUDENTS.length + 50).padStart(2, "0");
  const row = {
    ...SEED_STUDENTS[0], id: `30000000-0000-4000-8000-0000000009${n}`, academy_student_profile_id: `40000000-0000-4000-8000-0000000009${n}`,
    academy_id: args.p_academy_id, academic_year_id: args.p_academic_year_id, full_name: args.p_full_name,
    student_phone: args.p_student_phone, parent_phone: args.p_parent_phone, level_id: level.id, level_name: level.name,
    participation_type: args.p_participation_type, created_at: "2026-12-13T09:00:00Z", updated_at: "2026-12-13T09:00:00Z",
  };
  STUDENTS.push(row);
  return [{ id: row.id, version: row.version }];
}

function listStudents({ args }) {
  const search = (args.p_search ?? "").toLowerCase();
  const rows = STUDENTS.filter((row) => row.academy_id === args.p_academy_id && row.academic_year_id === args.p_academic_year_id)
    .filter((row) => !search || row.full_name.toLowerCase().includes(search) || row.student_phone.includes(search))
    .filter((row) => !args.p_level_id || row.level_id === args.p_level_id)
    .filter((row) => !args.p_participation_type || row.participation_type === args.p_participation_type)
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  const start = args.p_page_index * args.p_page_size;
  return { rows: rows.slice(start, start + args.p_page_size), total: rows.length };
}

const assessment = (academyId, n, type, title, status, kinds) => ({
  id: `50000000-0000-4000-8000-0000000000${n}`, academy_id: academyId, type, title, status,
  academic_year_id: YEARS.find((year) => year.academy_id === academyId).id, audience: "level", level_id: LEVELS[0].id,
  track_id: null, group_ids: [], max_score: "20", marked_count: 0, audience_count: 3,
  created_at: `2026-11-${n}T09:00:00Z`, due_at: type === "assignment" ? "2026-12-20T18:00:00Z" : null,
  opens_at: null, closes_at: null, processing_pending: false, labels: [],
  parts: kinds.map((kind, index) => ({ title: `Part ${index + 1}`, kind })),
});
export const ASSESSMENTS = [
  assessment(ALPHA.id, "11", "assignment", "Algebra homework", "active", ["online_questions"]),
  assessment(ALPHA.id, "12", "assignment", "Geometry worksheet", "active", ["answer_sheet"]),
  assessment(ALPHA.id, "13", "exam", "Midterm exam", "preparing", ["question_sheet"]),
  assessment(BETA.id, "21", "assignment", "Beta-only essay", "active", ["file_upload"]),
];
function listAssessments({ args }) {
  const search = (args.p_search ?? "").toLowerCase();
  const items = ASSESSMENTS.filter((row) => row.academy_id === args.p_academy_id)
    .filter((row) => args.p_types.includes(row.type))
    .filter((row) => !search || row.title.toLowerCase().includes(search))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { total: items.length, items: items.slice(args.p_offset, args.p_offset + args.p_limit) };
}

const HOME = {
  year: 2026, asOf: "2026-12-13T10:00:00Z", attentionCount: 0,
  students: { total: 5, online: 2, levels: LEVELS.map((level, index) => ({ id: level.id, name: level.name, total: index ? 2 : 3, online: 1 })) },
  attention: [], today: [], attendance: [], watch: [], assignments: [], recent: [],
};

/** Handlers keyed by `table:<name>` or `rpc:<name>`. Tables return rows that the stand-in filters. */
export const fixtures = {
  "table:academy_memberships": ({ user }) => (user ? MEMBERSHIPS.filter((row) => row.user_id === user.id) : [])
    .map((row) => {
      const { name, slug, icon } = academyOf(row.academy_id);
      return { ...row, academies: { name, slug, icon } };
    }),
  "table:profiles": ({ user }) => (user ? [{ id: user.id, full_name: user.name, display_name: null, avatar_path: null }] : []),
  "table:student_profiles": ({ user }) => user?.id === "00000000-0000-4000-8000-000000000002" ? [{ user_id: user.id, level_id: LEVELS[0].id, parent_phone: "+201000000003", parent_phone_verified_at: "2026-09-01T00:00:00Z" }] : [],
  "table:global_levels": () => LEVELS,
  "table:academy_levels": scoped(ACADEMY_LEVELS),
  "table:academy_tracks": () => [],
  "table:academic_years": scoped(YEARS),
  "table:labels": () => [],
  "table:annual_student_records": scoped(STUDENTS),
  "table:schedules": () => [],
  "table:schedule_sessions": () => [],
  "table:schedule_slots": () => [],
  "table:schedule_occurrence_names": () => [],
  "table:groups": () => [],
  "rpc:list_assessments": guarded(listAssessments),
  // Only the cross-academy answer is modeled: the database returns null for another academy's id.
  "rpc:get_assignment": guarded(({ args }) => {
    const row = ASSESSMENTS.find((entry) => entry.id === args.p_assignment_id);
    if (!row || row.academy_id !== args.p_academy_id) return null;
    throw new Error("The golden-path suite does not model assignment details");
  }),
  "rpc:own_suspended_staff_academies": () => [],
  "rpc:is_staff_account": ({ user }) => user?.id === "00000000-0000-4000-8000-000000000001",
  "rpc:was_removed_from_academy": () => false,
  "rpc:concern_unread": guarded(() => ({ concerns: 0, messages: 0, mentions: 0 })),
  "rpc:announcement_unread": guarded(() => 0),
  // The staff sidebar bell reads its unread total on every page; the list loads only when it opens.
  "rpc:notification_unread": guarded(() => ({ count: 0 })),
  "rpc:announcement_staff_context": guarded(({ user, args }) => {
    const role = MEMBERSHIPS.find((row) => row.user_id === user?.id && row.academy_id === args.p_academy_id)?.role ?? "instructor";
    const manager = ["owner", "head_admin", "admin"].includes(role);
    return { role, yearId: YEARS.find((year) => year.academy_id === args.p_academy_id)?.id ?? null, manager, canPublish: manager, scope: [] };
  }),
  // A search for "bento" returns published cards of varied length (the three-lane layout check); otherwise empty.
  "rpc:list_announcements": guarded(({ args }) => ({ items: args.p_query === "bento" ? BENTO_ANNOUNCEMENTS : [] })),
  "rpc:announcement_class_prefill": guarded(({ args }) => args.p_session_id ? {
    target: { kind: "group", id: "20000000-0000-4000-8000-000000000001", label: "Physics B" },
    records: [{ kind: "session", id: args.p_session_id, label: "Physics", info: "Physics B", at: "2026-12-15T15:00:00Z", destination: args.p_session_id, pending: false }],
  } : null),
  "rpc:announcement_record_search": guarded(({ args }) => ({ hasMore: false, items: [
    { kind: "content_lesson", id: "40000000-0000-4000-8000-000000000001", label: "Waves and sound", info: "draft", level: LEVELS[0].name, destination: "40000000-0000-4000-8000-000000000001", pending: true },
    { kind: "exam", id: "40000000-0000-4000-8000-000000000002", label: "Waves quiz", info: LEVELS[0].name, level: LEVELS[0].name, destination: "40000000-0000-4000-8000-000000000002", assessment: "exam", pending: true },
    { kind: "schedule", id: "40000000-0000-4000-8000-000000000003", label: "Physics B weekly", info: "Room 1", destination: "40000000-0000-4000-8000-000000000003", pending: false },
  ].filter((item) => item.label.toLowerCase().includes(String(args.p_query ?? "").toLowerCase())) })),
  "rpc:search_announcement_audience": guarded(({ args }) => [
    { kind: "level", id: LEVELS[0].id, label: LEVELS[0].name, detail: "3 students" },
    { kind: "group", id: "20000000-0000-4000-8000-000000000001", label: "Physics B", detail: LEVELS[0].name },
  ].filter((option) => !args.p_kind || option.kind === args.p_kind)),
  "rpc:preview_announcement_audience": guarded(({ args }) => args.p_input?.mode === "staff" ? { students: 0, parents: 0, staff: 2 }
    : { students: 3, parents: args.p_input?.delivery === "students" ? 0 : 3, staff: 0 }),
  "rpc:get_offering_track_labels": guarded(() => []),
  "rpc:get_student_code_settings": guarded(() => ({ enabled: false, defaultPattern: null, version: 0, levels: [] })),
  // The staff sidebar and search hide Registrations until the academy has one.
  "rpc:list_student_booking_registrations": guarded(() => ({ total: 0, rows: [] })),
  "rpc:staff_home": guarded(() => HOME),
  "rpc:list_live_sessions": guarded(() => []),
  "rpc:list_past_sessions": guarded(() => []),
  "rpc:list_student_records": guarded(listStudents),
  "rpc:create_student_record": guarded(createStudent),
  "rpc:list_my_student_academies": ({ user }) => user?.id === "00000000-0000-4000-8000-000000000002" ? STUDENT_ACADEMIES : [],
  "rpc:get_my_student_academy": ({ user, args }) => user?.id === "00000000-0000-4000-8000-000000000002" ? STUDENT_ACADEMIES.find((a) => a.slug === args.p_slug) ?? null : null,
  "rpc:list_my_student_cards": () => [],
  "rpc:list_my_lesson_curriculum": () => ({ lessons: [], total: 0, hasMore: false, resume: null, spotlight: null }),
  "rpc:list_my_curriculum_artwork": () => ({ academy: null, sections: [], lessons: [] }),
  "rpc:list_my_assignments": () => ({ items: [], hasMore: false, total: 0 }),
  "rpc:list_my_exams": () => ({ items: [], total: 0 }),
  "rpc:list_my_results": () => ({ items: [] }),
  "rpc:list_my_attendance": () => ({ items: [] }),
  "rpc:list_my_classes": () => ({ sessions: [], planned: [] }),
  "rpc:list_my_assessment_dates": () => ({ assignments: [], exams: [] }),
  "rpc:get_my_content_lesson": () => null,
  "rpc:get_my_lesson_place": () => null,
  "rpc:notification_unread": () => ({ count: 0 }),
};
