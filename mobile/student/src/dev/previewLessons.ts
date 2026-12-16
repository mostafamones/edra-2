import type { LessonAccessService } from "../api/lessonAccess.ts";
import { PreviewLessonAccessService } from "./previewLessonAccess.ts";
import type {
  DetailResult,
  LessonCall,
  LessonDetail,
  LessonItem,
  LessonPage,
  LessonRef,
  LessonRow,
  LessonsResult,
  Library,
  LibraryAcademy,
  LibraryCall,
  LibraryEntry,
  StudentLessonsService,
  UnitCall,
  UnitNode,
  UnitPage,
  UnitSection,
  UnitSummary,
} from "../api/studentLessons.ts";
import { PREVIEW_ACADEMIES } from "./previewJoin.ts";
import { PREVIEW_JOIN, PREVIEW_LESSONS, type PreviewJoinScenario, type PreviewLessonsScenario } from "./samples.ts";

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

const T = PREVIEW_LESSONS.titles;
const id = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;

const unit = (n: number, title: string, artwork: UnitSummary["artwork"], completed: number, total: number, upcoming = 0, continueLessonId: string | null = null): UnitSummary => ({
  kind: "unit",
  id: id(n),
  title,
  artwork,
  lessons: { completed, total, upcoming },
  continueLessonId,
});

const lesson = (n: number, title: string, state: LessonRow["state"], extra: Partial<LessonRow> = {}): LessonRow => ({
  kind: "lesson",
  id: id(n),
  title,
  state,
  lockReason: state === "locked" ? "access" : null,
  blocker: null,
  access: state === "upcoming" ? null : { status: state === "locked" ? "locked" : state === "expired" ? "expired" : state === "revoked" ? "revoked" : "active", expiresAt: null },
  progress: state === "upcoming" ? null : { completed: state === "completed" ? 2 : 0, total: 2 },
  publishedAt: state === "upcoming" ? null : "2026-11-02T08:00:00.000Z",
  scheduledFor: null,
  artwork: null,
  continue: false,
  ...extra,
});

/** The physics academy's curriculum: My lessons, or Show all with upcoming and eligible lessons. */
function physics(all: boolean): LibraryEntry[] {
  const entries: LibraryEntry[] = [
    unit(1, T.motion, { id: "physics/orbit", color: null }, 3, 8, all ? 1 : 0, id(20)),
    unit(2, T.waves, { id: "physics/atom", color: null }, 1, 2),
    // Not bundled in the app: shows the built-in fallback with the academy's tint.
    unit(3, T.optics, { id: "physics/prism", color: "#e0661c" }, 4, 4),
    lesson(4, T.gravity, "resume", { progress: { completed: 1, total: 3 }, continue: true, artwork: { id: "mathematics/unit-circle", color: null } }),
    lesson(8, T.vectors, "start", { artwork: { id: "physics/atom", color: null } }),
    lesson(5, T.safety, "locked", { lockReason: "lesson_order", blocker: { lessonId: id(4), title: T.gravity }, artwork: { id: "chemistry/flask", color: null } }),
  ];
  if (all) {
    entries.push(
      lesson(6, T.rotation, "upcoming", { scheduledFor: "2026-12-22T14:00:00.000Z", artwork: { id: "physics/orbit", color: null } }),
      lesson(7, T.revision, "locked", { artwork: { id: "coding/algorithms", color: null } }),
    );
  }
  return entries;
}

function languages(): LibraryEntry[] {
  return [
    unit(11, T.essays, { id: "languages/open-book", color: null }, 2, 6),
    unit(12, T.writing, null, 0, 5),
    lesson(13, T.reading, "expired", { access: { status: "expired", expiresAt: "2026-12-03T10:00:00.000Z" }, progress: { completed: 2, total: 2 } }),
    lesson(14, T.grammar, "revoked", { access: { status: "revoked", expiresAt: null }, progress: { completed: 1, total: 2 } }),
    lesson(15, T.notes, "completed", { artwork: { id: "biology/double-helix", color: "#2f6fe0" } }),
  ];
}

/** The joining preview scenario that provides each Lessons scenario's connected academies. */
export function academiesScenario(scenario: PreviewLessonsScenario): PreviewJoinScenario {
  switch (scenario) {
    case "lessonsOne":
    case "lessonsEmpty":
      return "landing";
    case "lessonsSuspended":
      return "landingSuspended";
    default:
      return "landingMany";
  }
}

/**
 * Deterministic Lessons library for the development preview, over the preview academies. Nothing leaves
 * the device; no academy publishes these titles.
 */
export class PreviewLessonsService implements StudentLessonsService {
  private readonly scenario: PreviewLessonsScenario;
  private reads = 0;
  private otherReads = 0;
  private readonly accessByLesson = new Map<string, PreviewLessonAccessService>();
  private readonly spent = new Set<string>();
  private readonly keys = new PreviewLessonAccessService("accessExtension");
  readonly access: LessonAccessService = {
    newKey: () => this.keys.newKey(),
    redeemCoupon: async (call) => this.accessByLesson.get(`${call.academyId}/${call.lessonId}`)?.redeemCoupon(call) ?? { ok: false, failure: { error: "not_found" } },
    extend: async (call) => {
      const service = this.accessByLesson.get(`${call.academyId}/${call.lessonId}`);
      if (!service) return { ok: false, failure: { error: "not_found" } };
      if (this.spent.has(call.academyId)) service.lesson = { ...service.lesson, extensionAvailable: false };
      const result = await service.extend(call);
      if (result.ok) this.spent.add(call.academyId);
      return result;
    },
  };
  private readonly detailReads = new Map<string, number>();

  constructor(scenario: PreviewLessonsScenario) {
    this.scenario = scenario;
  }

  async library(call: LibraryCall): Promise<LessonsResult<Library>> {
    await wait(600, call.signal);
    if (call.signal?.aborted || !call.scope.isActive) return { ok: false, error: "cancelled" };
    this.reads += 1;
    if (this.scenario === "lessonsBlocked") return { ok: false, error: "student_required" };
    if (this.scenario === "lessonsFails" && this.reads === 1) return { ok: false, error: "network" };
    if (this.scenario === "lessonsRefreshFails" && this.reads === 2) return { ok: false, error: "network" };
    const all = call.show === "all";
    const groups = this.groups(all, call.academyId ?? null).map((group) => ({
      ...group,
      entries: group.entries.map((entry) => entry.kind === "lesson" ? this.currentRow(group.id, entry) : entry),
    }));
    return { ok: true, value: { scope: call.show, academies: groups } };
  }

  async unit(call: UnitCall): Promise<DetailResult<UnitPage>> {
    await wait(500, call.signal);
    if (call.signal?.aborted || !call.scope.isActive) return { ok: false, error: "cancelled" };
    if (this.scenario === "lessonsBlocked") return { ok: false, error: "student_required" };
    if (this.scenario === "lessonsPageErrors" && this.count(`unit:${call.unitId}`) === 1) return { ok: false, error: "network" };
    const all = call.show === "all";
    const group = this.groups(all, call.academyId)[0];
    const summary = group?.entries.find((entry): entry is UnitSummary => entry.kind === "unit" && entry.id === call.unitId);
    if (!group || group.status !== "ok" || !summary) return group && group.status === "unavailable" ? { ok: false, error: "learning_unavailable", reason: group.access === "active" ? "unavailable" : group.access } : { ok: false, error: "not_found" };
    const project = (node: UnitNode): UnitNode => node.kind === "lesson"
      ? this.currentRow(group.id, node)
      : { ...node, children: node.children.map(project) };
    const children = unitTree(summary, all).map(project);
    const expand = summary.id === id(1) && all ? [id(33)] : [];
    return {
      ok: true,
      value: {
        scope: call.show,
        academy: { id: group.id, name: group.name, slug: group.slug, access: group.access, artwork: group.artwork },
        truncated: false,
        unit: summary,
        expand,
        children,
      },
    };
  }

  async lesson(call: LessonCall): Promise<DetailResult<LessonPage>> {
    await wait(500, call.signal);
    if (call.signal?.aborted || !call.scope.isActive) return { ok: false, error: "cancelled" };
    if (this.scenario === "lessonsBlocked") return { ok: false, error: "student_required" };
    const group = this.groups(true, call.academyId)[0];
    if (group?.status === "unavailable") return { ok: false, error: "learning_unavailable", reason: group.access === "active" ? "unavailable" : group.access };
    if (!group || group.status !== "ok") return { ok: false, error: "not_found" };
    const place = lessonIndex(group.entries).get(call.lessonId);
    if (!place || place.row.state === "upcoming") return { ok: false, error: "not_found" };
    const reads = this.count(`lesson:${call.lessonId}`);
    if (this.scenario === "lessonsPageErrors") {
      if (place.row.state === "revoked") return { ok: false, error: "learning_unavailable", reason: "suspended" };
      if (place.row.state === "locked" && place.row.lockReason === "access") return { ok: false, error: "not_found" };
      if (reads === 2) return { ok: false, error: "unavailable" };
    }
    const key = `${group.id}/${call.lessonId}`;
    let lesson = detailFor(place.row);
    if (lesson.state === "expired" || lesson.state === "revoked" || lesson.lockReason === "access") {
      let access = this.accessByLesson.get(key);
      if (!access) {
        access = new PreviewLessonAccessService("accessExtension");
        access.lesson = { ...lesson, lessonId: lesson.id, academyId: group.id, academyName: group.name, academyAccess: group.access };
        this.accessByLesson.set(key, access);
      }
      const current = access.read();
      if (current.access.status === "active") lesson = detailFor({ ...place.row, state: "start", access: current.access, lockReason: null });
      if (this.spent.has(group.id)) lesson = { ...lesson, extensionAvailable: false };
    }
    return {
      ok: true,
      value: { academy: { id: group.id, name: group.name, slug: group.slug, access: group.access }, lesson, place: { path: place.path, next: place.next } },
    };
  }

  private currentRow(academyId: string, row: LessonRow): LessonRow {
    const access = this.accessByLesson.get(`${academyId}/${row.id}`)?.read().access;
    return access?.status === "active" ? { ...row, state: "start", access, lockReason: null, blocker: null } : row;
  }

  private count(key: string): number {
    const reads = (this.detailReads.get(key) ?? 0) + 1;
    this.detailReads.set(key, reads);
    return reads;
  }

  private groups(all: boolean, only: string | null): LibraryAcademy[] {
    const wanted = (group: { id: string }) => !only || group.id === only;
    const base = { slug: "preview", truncated: false } as const;
    const first: LibraryAcademy = {
      ...base,
      id: PREVIEW_ACADEMIES.academy.id,
      name: PREVIEW_JOIN.academy,
      access: "active",
      status: "ok",
      artwork: { id: "physics/orbit", color: null },
      entries: this.scenario === "lessonsEmpty" && !all ? [] : physics(all),
    };
    const firstGroup: LibraryAcademy = this.scenario === "lessonsSuspended" ? { ...first, access: "suspended", status: "unavailable", entries: [] } : first;
    const groups = [firstGroup].filter(wanted);
    // Built only when requested, so a single-academy read never spends the partial scenario's failure.
    if (academiesScenario(this.scenario) !== "landing" && wanted(PREVIEW_ACADEMIES.other)) groups.push(this.other());
    return groups;
  }

  private other(): LibraryAcademy {
    const failing = this.scenario === "lessonsPartial" && this.otherReads++ === 0;
    return {
      id: PREVIEW_ACADEMIES.other.id,
      name: PREVIEW_JOIN.otherAcademy,
      slug: "preview-languages",
      access: "active",
      status: failing ? "failed" : "ok",
      artwork: { id: "languages/open-book", color: null },
      truncated: false,
      entries: failing ? [] : languages(),
    };
  }
}

// ---------------------------------------------------------------------------------------------------------
// Unit trees and lesson detail

const section = (n: number, title: string, children: UnitNode[]): UnitSection => {
  const lessons = flatLessons(children);
  return {
    kind: "section",
    id: id(n),
    title,
    artwork: null,
    lessons: {
      completed: lessons.filter((row) => row.state === "completed").length,
      total: lessons.filter((row) => row.state !== "upcoming").length,
      upcoming: lessons.filter((row) => row.state === "upcoming").length,
    },
    children,
  };
};

function flatLessons(nodes: readonly UnitNode[]): LessonRow[] {
  return nodes.flatMap((node) => (node.kind === "lesson" ? [node] : flatLessons(node.children)));
}

const generated = (unitNumber: number, index: number) => `00000000-0000-4000-8000-000000002${String(unitNumber).padStart(2, "0")}${index}`;

/** The unit's tree: a nested curriculum for the first physics unit, otherwise its counts as a flat list. */
function unitTree(summary: UnitSummary, all: boolean): UnitNode[] {
  if (summary.id === id(1)) {
    const applications: UnitNode[] = [
      section(34, T.orbits, [lesson(25, T.satellites, "start"), lesson(26, T.banking, "locked")]),
      lesson(27, T.loops, "expired", { access: { status: "expired", expiresAt: "2026-12-14T18:00:00.000Z" }, progress: { completed: 1, total: 2 } }),
    ];
    if (all) applications.push(lesson(29, T.rotation, "upcoming", { scheduledFor: "2026-12-22T14:00:00.000Z" }));
    return [
      section(31, T.angular, [lesson(21, T.radians, "completed"), lesson(22, T.period, "completed")]),
      section(32, T.centripetal, [
        lesson(23, T.tangential, "completed"),
        lesson(20, T.acceleration, "resume", { progress: { completed: 1, total: 4 }, continue: true }),
        lesson(24, T.force, "locked", { lockReason: "lesson_order", blocker: { lessonId: id(20), title: T.acceleration } }),
      ]),
      section(33, T.applications, applications),
    ];
  }
  const unitNumber = Number(summary.id.slice(-2));
  return Array.from({ length: summary.lessons.total }, (_, index) =>
    lesson(0, `${summary.title} · ${index + 1}`, index < summary.lessons.completed ? "completed" : "start", { id: generated(unitNumber, index) }),
  );
}

type Place = Readonly<{ row: LessonRow; path: LessonRef[]; next: LessonRef | null }>;

/** Every lesson in an academy's library and unit trees (Show all), with its ancestor sections and Next lesson. */
function lessonIndex(entries: readonly LibraryEntry[]): Map<string, Place> {
  const index = new Map<string, Place>();
  const ordered: { row: LessonRow; path: LessonRef[] }[] = [];
  const walk = (nodes: readonly UnitNode[], path: LessonRef[]) => {
    for (const node of nodes) {
      if (node.kind === "lesson") ordered.push({ row: node, path });
      else walk(node.children, [...path, { id: node.id, title: node.title }]);
    }
  };
  for (const entry of entries) {
    if (entry.kind === "lesson") ordered.push({ row: entry, path: [] });
    else walk(unitTree(entry, true), [{ id: entry.id, title: entry.title }]);
  }
  const published = ordered.filter((item) => item.row.state !== "upcoming");
  published.forEach((item, position) => {
    const following = published[position + 1];
    index.set(item.row.id, { ...item, next: following ? { id: following.row.id, title: following.row.title } : null });
  });
  for (const item of ordered) if (!index.has(item.row.id)) index.set(item.row.id, { ...item, next: null });
  return index;
}

/** A lesson's preview detail: three videos, a document, an assignment and its answers, shaped by the row's state. */
function detailFor(row: LessonRow): LessonDetail {
  const state = row.state === "upcoming" ? "start" : row.state;
  const active = row.access?.status === "active";
  const watched = state === "completed";
  const resuming = state === "resume";
  const video = (n: number, title: string, length: number, done: boolean, position: number | null = null): LessonItem => ({
    id: id(70 + n),
    kind: "explanation",
    title,
    available: active,
    assessmentKind: null,
    assessmentId: null,
    progress: done || position ? { completed: done, watchedSeconds: done ? length : (position ?? 0), durationSeconds: length, positionSeconds: position } : { completed: false, watchedSeconds: 0, durationSeconds: length, positionSeconds: null },
  });
  const items: LessonItem[] = [
    video(1, T.direction, 332, watched || resuming),
    video(2, T.toward, 596, watched, resuming ? 90 : null),
    { id: id(73), kind: "document", title: T.sheet, available: active, assessmentKind: null, assessmentId: null, progress: null },
    video(4, T.worked, 428, watched),
    { id: id(75), kind: "assessment", title: T.calculating, available: active, assessmentKind: "assignment", assessmentId: id(80), progress: null },
    { id: id(76), kind: "answer", title: T.calculatingAnswers, available: watched, assessmentKind: "assignment", assessmentId: id(80), progress: null },
  ];
  const accessLocked = state === "locked" && row.lockReason === "access";
  return {
    id: row.id,
    title: row.title,
    description: "",
    state,
    lockReason: row.lockReason,
    blocker: row.blocker,
    access: row.access ?? { status: "locked", expiresAt: null },
    accessDays: 14,
    extensionAvailable: state === "expired",
    couponType: accessLocked || state === "expired" || state === "revoked" ? T.coupon : null,
    prerequisitesMet: !accessLocked,
    prerequisites: accessLocked
      ? [
          { kind: "access", lessonId: id(20), lessonTitle: T.acceleration, assessmentId: null, title: T.acceleration, satisfied: true },
          { kind: "exam", lessonId: id(20), lessonTitle: T.acceleration, assessmentId: id(81), title: T.prerequisiteExam, satisfied: false },
        ]
      : [],
    progress: { completed: watched ? 4 : resuming ? 1 : 0, total: 4 },
    items,
  };
}
