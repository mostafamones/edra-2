import type { AcademiesFailure, AcademiesService, AcademyDetail, ConnectedAcademy } from "../../api/academies.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import { ACADEMY_MESSAGES } from "./messages.ts";

/**
 * - `loading`: reading the connected academies.
 * - `ready`: at least one academy; `selectedId` and its `detail` are shown.
 * - `empty`: no connected academy; the empty landing with the first-academy actions.
 * - `failed`: the list couldn't be read; Try again.
 * - `blocked`: not a student account, or the login number is unverified; Sign out.
 */
export type LandingPhase = "loading" | "ready" | "empty" | "failed" | "blocked";

export type DetailState =
  | Readonly<{ status: "loading" }>
  | Readonly<{ status: "ready"; detail: AcademyDetail }>
  | Readonly<{ status: "failed"; message: string; gone: boolean }>;

export type AcademyLandingDependencies = Readonly<{
  service: AcademiesService;
  /** The signed-in account. The landing is mounted per account, and stops committing once it ends. */
  scope: AccountScope;
  /** The academy to open: the one just joined or chosen. Else the first listed. */
  preferredId: string | null;
  /** Remembers the selection for this signed-in session (memory only). */
  onSelect?: (academyId: string) => void;
}>;

function messageOf(error: AcademiesFailure): string {
  switch (error) {
    case "network":
      return ACADEMY_MESSAGES.network;
    case "rate_limited":
      return ACADEMY_MESSAGES.rateLimited;
    case "student_required":
      return ACADEMY_MESSAGES.studentRequired;
    case "phone_unverified":
      return ACADEMY_MESSAGES.phoneUnverified;
    case "not_connected":
      return ACADEMY_MESSAGES.notConnected;
    default:
      return ACADEMY_MESSAGES.loadFailed;
  }
}

/**
 * The selected academy for one signed-in account: the connected list for the selector, then the selected
 * academy's access and current-year record. A newer selection or reload supersedes older answers, and an
 * answer for another academy or an ended account is dropped, so one academy's record never shows under
 * another and nothing reaches the next account.
 */
export class AcademyLandingModel extends Model {
  phase: LandingPhase = "loading";
  academies: readonly ConnectedAcademy[] = [];
  selectedId: string | null = null;
  detail: DetailState = { status: "loading" };
  error: string | null = null;

  private readonly deps: AcademyLandingDependencies;
  private readonly listRequest = new LatestRequest();
  private readonly detailRequest = new LatestRequest();
  private preferredId: string | null;
  private started = false;
  private disposed = false;

  constructor(deps: AcademyLandingDependencies) {
    super();
    this.deps = deps;
    this.preferredId = deps.preferredId;
  }

  get selected(): ConnectedAcademy | null {
    return this.academies.find((academy) => academy.id === this.selectedId) ?? null;
  }

  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    void this.load();
  }

  /** Reload the list (failed or gone), or the selected academy's details. */
  retry(): void {
    if (this.disposed) return;
    if (this.phase === "failed" || (this.detail.status === "failed" && this.detail.gone)) {
      void this.load();
    } else if (this.phase === "ready" && this.detail.status === "failed" && this.selectedId) {
      void this.loadDetail(this.selectedId);
    }
  }

  select(academyId: string): void {
    if (this.disposed || this.phase !== "ready" || !this.academies.some((academy) => academy.id === academyId)) return;
    if (academyId === this.selectedId && this.detail.status !== "failed") return;
    this.preferredId = academyId;
    this.selectedId = academyId;
    this.deps.onSelect?.(academyId);
    void this.loadDetail(academyId);
  }

  dispose(): void {
    this.disposed = true;
    this.listRequest.cancel();
    this.detailRequest.cancel();
  }

  private get active(): boolean {
    return !this.disposed && this.deps.scope.isActive;
  }

  private async load(): Promise<void> {
    const ticket = this.listRequest.begin();
    this.detailRequest.cancel();
    this.phase = "loading";
    this.error = null;
    this.changed();
    const result = await this.deps.service.list({ scope: this.deps.scope, signal: ticket.signal });
    if (!this.active || !ticket.isCurrent()) return;
    if (!result.ok) {
      if (result.error === "cancelled" || result.error === "unauthenticated") return;
      this.phase = result.error === "student_required" || result.error === "phone_unverified" ? "blocked" : "failed";
      this.error = messageOf(result.error);
      this.changed();
      return;
    }
    this.academies = result.value;
    if (result.value.length === 0) {
      this.selectedId = null;
      this.phase = "empty";
      this.changed();
      return;
    }
    const preferred = result.value.find((academy) => academy.id === this.preferredId);
    this.selectedId = (preferred ?? result.value[0]!).id;
    if (!preferred && this.preferredId !== null) this.deps.onSelect?.(this.selectedId);
    this.preferredId = this.selectedId;
    this.phase = "ready";
    void this.loadDetail(this.selectedId);
  }

  private async loadDetail(academyId: string): Promise<void> {
    const ticket = this.detailRequest.begin();
    this.detail = { status: "loading" };
    this.changed();
    const result = await this.deps.service.detail(academyId, { scope: this.deps.scope, signal: ticket.signal });
    if (!this.active || !ticket.isCurrent() || this.selectedId !== academyId) return;
    if (result.ok) {
      this.detail = { status: "ready", detail: result.value };
    } else {
      if (result.error === "cancelled" || result.error === "unauthenticated") return;
      if (result.error === "student_required" || result.error === "phone_unverified") {
        this.phase = "blocked";
        this.error = messageOf(result.error);
      } else {
        this.detail = { status: "failed", message: messageOf(result.error), gone: result.error === "not_connected" };
      }
    }
    this.changed();
  }
}
