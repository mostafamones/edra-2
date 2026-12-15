import type { StudentId, StudentIdsCall, StudentIdsResult, StudentIdsService } from "../api/studentIds.ts";
import type { AccountScope } from "../core/scope.ts";
import { PREVIEW_ACADEMIES } from "./previewJoin.ts";
import { PREVIEW_ID, type PreviewIdScenario } from "./samples.ts";

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

const physics: StudentId = {
  academy: { id: PREVIEW_ACADEMIES.academy.id, name: PREVIEW_ACADEMIES.academy.name, slug: "preview-physics", icon: "school", bannerArtwork: "physics/orbit", bannerColor: null },
  startYear: 2026,
  access: "active",
  record: { fullName: PREVIEW_ID.recordName, levelName: "Second Secondary" },
  details: { trackName: "Science", groupName: "Saturday 4 PM", participationType: "in_person" },
  studentCode: PREVIEW_ID.codes.first,
  qrPayload: PREVIEW_ID.codes.first,
};
const languages: StudentId = {
  academy: { id: PREVIEW_ACADEMIES.other.id, name: PREVIEW_ACADEMIES.other.name, slug: "preview-languages", icon: "school", bannerArtwork: "languages/open-book", bannerColor: "#0f766e" },
  startYear: 2026,
  access: "suspended",
  record: { fullName: PREVIEW_ID.recordName, levelName: "Second Secondary" },
  details: { trackName: null, groupName: null, participationType: "online_only" },
  studentCode: null,
  qrPayload: null,
};

function idsFor(scenario: PreviewIdScenario): readonly StudentId[] {
  switch (scenario) {
    case "idMany":
    case "idAccountEnds":
      return [physics, languages];
    case "idSingle":
      return [physics];
    case "idArabic":
      return [{ ...physics, record: { ...physics.record, fullName: PREVIEW_ID.arabicName }, studentCode: PREVIEW_ID.codes.long, qrPayload: PREVIEW_ID.codes.long }];
    case "idNotStarted":
      return [{ ...physics, access: "not_started", details: { ...physics.details, groupName: null } }];
    default:
      return [];
  }
}

/**
 * Deterministic IDs for the development preview. Nothing leaves the device; the synthetic codes are never
 * issued by an academy. `idAccountEnds` ends the preview account shortly after the IDs show.
 */
export class PreviewStudentIdsService implements StudentIdsService {
  private readonly scenario: PreviewIdScenario;
  private reads = 0;

  constructor(scenario: PreviewIdScenario) {
    this.scenario = scenario;
  }

  async list(call: StudentIdsCall): Promise<StudentIdsResult> {
    await wait(500, call.signal);
    if (call.signal?.aborted || !call.scope.isActive) return { ok: false, error: "cancelled" };
    this.reads += 1;
    if (this.scenario === "idFails" && this.reads === 1) return { ok: false, error: "network" };
    if (this.scenario === "idBlocked") return { ok: false, error: "student_required" };
    if (this.scenario === "idAccountEnds") endLater(call.scope);
    return { ok: true, value: idsFor(this.scenario) };
  }
}

function endLater(scope: AccountScope) {
  setTimeout(() => scope.end(), 3000);
}
