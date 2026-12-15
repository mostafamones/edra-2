import type { AcademiesCall, AcademiesResult, AcademiesService, AcademyAccess, AcademyDetail, ConnectedAcademy } from "../api/academies.ts";
import type { InvitationPreviewResult } from "../api/invitationPreview.ts";
import type { Confirmation, JoinGroup, JoinIntent, JoinOutcome, JoinProgram, JoinService, JoinState } from "../api/invitations.ts";
import type { InvitationLink } from "../links/deepLinks.ts";
import type { InvitationServices } from "../services.tsx";
import { PREVIEW_JOIN, type PreviewJoinScenario } from "./samples.ts";

const ACADEMY = { id: "00000000-0000-4000-8000-0000000000a1", name: PREVIEW_JOIN.academy, icon: "physics/orbit" };
const OTHER = { id: "00000000-0000-4000-8000-0000000000a2", name: PREVIEW_JOIN.otherAcademy, icon: "languages/open-book" };
/** The preview academies' ids, shared with the student ID preview so the shell's ID shortcut opens the same academy. */
export const PREVIEW_ACADEMIES = { academy: ACADEMY, other: OTHER } as const;
const FIRST = "0".repeat(63) + "1";
const SECOND = "0".repeat(63) + "2";
const RECORD = { fullName: "Preview Student", levelName: "Second Secondary", trackName: "Science", groupName: "Saturday 4 PM", studentCode: "PRV-0042" };

const SCIENCE = "00000000-0000-4000-8000-0000000000c1";
const ARTS = "00000000-0000-4000-8000-0000000000c2";
const GROUP_A = "00000000-0000-4000-8000-0000000000d1";
const GROUP_B = "00000000-0000-4000-8000-0000000000d2";
const GROUP_C = "00000000-0000-4000-8000-0000000000d3";
const GROUP_D = "00000000-0000-4000-8000-0000000000d4";

const group = (id: string, name: string, seatsLeft: number | null, slots: [number, string][], location: string | null = null): JoinGroup => ({
  id,
  name,
  full: seatsLeft === 0,
  seatsLeft,
  slots: slots.map(([weekday, startsAt]) => ({ weekday, startsAt, location })),
});

/** The preview academy's offer for Second Secondary: Science and Arts, or one program without tracks. */
function programs(scenario: PreviewJoinScenario, round: number): JoinProgram[] {
  const groupA = group(GROUP_A, "Group A", scenario === "enrollGroupFull" && round > 1 ? 0 : 3, [[0, "16:30"], [2, "16:30"]], "Hall 1");
  const groupB = group(GROUP_B, scenario === "enrollChanged" && round > 1 ? "Group B (Monday)" : "Group B", null, [[1, "18:00"], [3, "18:00"]], "Hall 2");
  const full = group(GROUP_C, "Group C", 0, [[6, "10:00"]], "Hall 1");
  const base = { levelId: "second-secondary", levelName: "Second Secondary" };
  switch (scenario) {
    case "enrollTracks":
      return [
        { ...base, trackId: SCIENCE, trackName: "Science", groups: [groupA, groupB, full] },
        { ...base, trackId: ARTS, trackName: "Arts", groups: [group(GROUP_D, "Arts evening", 8, [[4, "19:00"]], "Hall 3")] },
      ];
    case "enrollNoGroups":
      return [{ ...base, trackId: SCIENCE, trackName: "Science", groups: [] }];
    default:
      return [{ ...base, trackId: SCIENCE, trackName: "Science", groups: [groupA, groupB, full] }];
  }
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

const TWO_ACADEMIES = new Set<PreviewJoinScenario>(["landingMany", "landingSuspended", "landingShell", "landingRefreshFails", "landingPartial", "landingContentSlow", "landingQuiet"]);

/**
 * The connected academies preview Home reads. A preview join adds the preview academy. Nothing
 * leaves the device.
 */
export class PreviewAcademiesService implements AcademiesService {
  private readonly scenario: PreviewJoinScenario;
  private readonly connected = new Map<string, AcademyAccess>();
  private lists = 0;
  private trackName: string | null = RECORD.trackName;
  private groupName: string | null = RECORD.groupName;

  constructor(scenario: PreviewJoinScenario) {
    this.scenario = scenario;
    if (scenario.startsWith("landing")) {
      this.connected.set(
        ACADEMY.id,
        scenario === "landingNotStarted" ? "not_started" : scenario === "landingSuspended" ? "suspended" : scenario === "landingNoYear" ? "no_current_year" : "active",
      );
    }
    if (TWO_ACADEMIES.has(scenario)) this.connected.set(OTHER.id, "active");
  }

  /** The connected preview academies and their access, for the preview student Home. */
  snapshot(): readonly (readonly [string, AcademyAccess])[] {
    return [...this.connected];
  }

  connect(academyId: string, intent?: JoinIntent): void {
    if (intent?.intent === "enroll") {
      const program = programs(this.scenario, intent.confirmation === SECOND ? 2 : 1).find((item) => item.trackId === intent.trackId);
      this.trackName = program?.trackName ?? null;
      this.groupName = program?.groups.find((item) => item.id === intent.groupId)?.name ?? null;
    } else if (this.scenario === "existingNoCode") {
      this.trackName = null;
    } else if (this.scenario === "entryChanged") {
      this.groupName = "Sunday 6 PM";
    }
    this.connected.set(academyId, "active");
  }

  async list(call: AcademiesCall): Promise<AcademiesResult<readonly ConnectedAcademy[]>> {
    await wait(600, call.signal);
    if (call.signal?.aborted) return { ok: false, error: "cancelled" };
    this.lists += 1;
    if (this.scenario === "landingFails" && this.lists === 1) return { ok: false, error: "network" };
    if (this.scenario === "landingRefreshFails" && this.lists === 2) return { ok: false, error: "network" };
    return {
      ok: true,
      value: [...this.connected].map(([id, access]) => {
        const academy = id === OTHER.id ? OTHER : ACADEMY;
        return { id, name: academy.name, slug: null, access, participationType: "in_person" };
      }),
    };
  }

  async detail(academyId: string, call: AcademiesCall): Promise<AcademiesResult<AcademyDetail>> {
    await wait(500, call.signal);
    if (call.signal?.aborted) return { ok: false, error: "cancelled" };
    const access = this.connected.get(academyId);
    if (!access) return { ok: false, error: "not_connected" };
    const academy = academyId === OTHER.id ? OTHER : ACADEMY;
    const other = academyId === OTHER.id;
    return {
      ok: true,
      value: {
        academy: { ...academy, slug: null },
        startYear: access === "no_current_year" ? null : 2026,
        access,
        record: access === "no_current_year" ? null : {
          fullName: RECORD.fullName,
          levelName: RECORD.levelName,
          trackName: other ? null : this.trackName,
          groupName: other ? null : this.groupName,
          participationType: other ? "online_only" : "in_person",
        },
      },
    };
  }
}

/** A deterministic joining service for the development preview. Nothing leaves the device. */
export class PreviewJoinService implements JoinService {
  private readonly scenario: PreviewJoinScenario;
  readonly academies: PreviewAcademiesService;
  private resolutions = 0;
  private completions = 0;

  constructor(scenario: PreviewJoinScenario) {
    this.scenario = scenario;
    this.academies = new PreviewAcademiesService(scenario);
  }

  get services(): InvitationServices {
    return { preview: this.preview, join: this, origin: PREVIEW_JOIN.origin };
  }

  preview = async (_invitation: InvitationLink, signal?: AbortSignal): Promise<InvitationPreviewResult> => {
    await wait(500, signal);
    if (signal?.aborted) return { ok: false, error: "cancelled" };
    if (this.scenario === "signedOutInvalid" || this.scenario === "invalid") return { ok: false, error: "invalid" };
    return {
      ok: true,
      value: { kind: "invite", academy: { name: PREVIEW_JOIN.academy, icon: "physics/orbit", bannerArtwork: "physics/orbit", bannerColor: null }, startYear: 2026 },
    };
  };

  async resolve(_invitation: InvitationLink, call: { signal?: AbortSignal }): Promise<JoinOutcome> {
    await wait(700, call.signal);
    if (call.signal?.aborted) return { ok: false, error: "cancelled" };
    this.resolutions += 1;
    if (this.scenario === "resolveFails" && this.resolutions === 1) return { ok: false, error: "network" };
    return { ok: true, value: this.state(this.resolutions > 1 && (this.scenario === "entryChanged" || this.scenario === "enrollGroupFull") ? SECOND : FIRST, this.resolutions) };
  }

  async complete(_invitation: InvitationLink, intent: JoinIntent, call: { signal?: AbortSignal }): Promise<JoinOutcome> {
    await wait(900, call.signal);
    if (call.signal?.aborted) return { ok: false, error: "cancelled" };
    this.completions += 1;
    if ((this.scenario === "lostConfirm" || this.scenario === "enrollLost") && this.completions === 1) return { ok: false, error: "network" };
    if (this.scenario === "entryChanged" && intent.confirmation === FIRST) {
      const fresh: JoinState = { result: "existing", academy: ACADEMY, student: { ...RECORD, groupName: "Sunday 6 PM" }, confirmation: SECOND as Confirmation };
      return { ok: false, error: "entry_changed", state: fresh };
    }
    if (this.scenario === "enrollChanged" && intent.confirmation === FIRST) {
      return { ok: false, error: "entry_changed", state: this.state(SECOND, 2) };
    }
    if (this.scenario === "enrollGroupFull" && intent.intent === "enroll" && intent.groupId === GROUP_A) {
      return { ok: true, value: { result: "group_full", academy: ACADEMY } };
    }
    this.academies.connect(ACADEMY.id, intent);
    return { ok: true, value: { result: "connected", academy: ACADEMY } };
  }

  private state(confirmation: string, round: number): JoinState {
    const c = confirmation as Confirmation;
    switch (this.scenario) {
      case "existingNoCode":
        return { result: "existing", academy: ACADEMY, student: { ...RECORD, studentCode: null, trackName: null }, confirmation: c };
      case "alreadyConnected":
        this.academies.connect(ACADEMY.id);
        return { result: "connected", academy: ACADEMY };
      case "enrollGroups":
      case "enrollTracks":
      case "enrollNoGroups":
      case "enrollGroupFull":
      case "enrollChanged":
      case "enrollLost":
        return { result: "enroll", academy: ACADEMY, confirmation: c, returning: false, programs: programs(this.scenario, round), groupOptional: true };
      case "enrollReturning":
        return { result: "enroll", academy: ACADEMY, confirmation: c, returning: true, programs: programs(this.scenario, round), groupOptional: true };
      case "enrollBooking":
        return { result: "enroll", academy: ACADEMY, confirmation: c, returning: false, programs: programs(this.scenario, round), groupOptional: false };
      case "archived":
        return { result: "staff_help", academy: ACADEMY, reason: "archived" };
      case "conflict":
        return { result: "staff_help", academy: ACADEMY, reason: "conflict" };
      case "mismatch":
        return { result: "staff_help", academy: ACADEMY, reason: "details" };
      case "closed":
        return { result: "closed", academy: ACADEMY };
      case "levelUnavailable":
        return { result: "level_unavailable", academy: ACADEMY };
      case "form":
        return { result: "form", academy: ACADEMY };
      case "invalid":
        return { result: "invalid", academy: null };
      default:
        return { result: "existing", academy: ACADEMY, student: RECORD, confirmation: c };
    }
  }
}
