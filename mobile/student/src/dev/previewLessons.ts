import type { LessonRow, LessonsResult, LessonsService, Library, LibraryAcademy, LibraryCall, LibraryEntry, UnitSummary } from "../api/studentLessons.ts";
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
    unit(1, T.motion, { id: "physics/orbit", color: null }, 3, all ? 10 : 8, all ? 1 : 0, id(20)),
    unit(2, T.waves, { id: "physics/atom", color: null }, 5, 9),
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
export class PreviewLessonsService implements LessonsService {
  private readonly scenario: PreviewLessonsScenario;
  private reads = 0;
  private otherReads = 0;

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
    const groups = this.groups(all, call.academyId ?? null);
    return { ok: true, value: { scope: call.show, academies: groups } };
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
