import type { InvitationPreviewResult } from "../api/invitationPreview.ts";
import type { Confirmation, JoinIntent, JoinOutcome, JoinService, JoinState } from "../api/invitations.ts";
import type { InvitationLink } from "../links/deepLinks.ts";
import type { InvitationServices } from "../services.tsx";
import { PREVIEW_JOIN, type PreviewJoinScenario } from "./samples.ts";

const ACADEMY = { id: "00000000-0000-4000-8000-0000000000a1", name: PREVIEW_JOIN.academy, icon: "physics/orbit" };
const FIRST = "0".repeat(63) + "1";
const SECOND = "0".repeat(63) + "2";
const RECORD = { fullName: "Preview Student", levelName: "Second Secondary", trackName: "Science", groupName: "Saturday 4 PM", studentCode: "PRV-0042" };

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

/** A deterministic joining service for the development preview. Nothing leaves the device. */
export class PreviewJoinService implements JoinService {
  private readonly scenario: PreviewJoinScenario;
  private resolutions = 0;
  private completions = 0;

  constructor(scenario: PreviewJoinScenario) {
    this.scenario = scenario;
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
    return { ok: true, value: this.state(this.resolutions > 1 && this.scenario === "entryChanged" ? SECOND : FIRST) };
  }

  async complete(_invitation: InvitationLink, intent: JoinIntent, call: { signal?: AbortSignal }): Promise<JoinOutcome> {
    await wait(900, call.signal);
    if (call.signal?.aborted) return { ok: false, error: "cancelled" };
    this.completions += 1;
    if (this.scenario === "lostConfirm" && this.completions === 1) return { ok: false, error: "network" };
    if (this.scenario === "entryChanged" && intent.confirmation === FIRST) {
      const fresh: JoinState = { result: "existing", academy: ACADEMY, student: { ...RECORD, groupName: "Sunday 6 PM" }, confirmation: SECOND as Confirmation };
      return { ok: false, error: "entry_changed", state: fresh };
    }
    return { ok: true, value: { result: "connected", academy: ACADEMY } };
  }

  private state(confirmation: string): JoinState {
    const c = confirmation as Confirmation;
    switch (this.scenario) {
      case "existingNoCode":
        return { result: "existing", academy: ACADEMY, student: { ...RECORD, studentCode: null, trackName: null }, confirmation: c };
      case "alreadyConnected":
        return { result: "connected", academy: ACADEMY };
      case "enroll":
        return { result: "enroll", academy: ACADEMY, confirmation: c, returning: false, programs: [], groupOptional: true };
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
