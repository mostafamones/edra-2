import type { AcademiesService, AcademyAccess } from "../../api/academies.ts";
import type { AccountService, AvatarInfo, StudentAccount, UpdatedNames } from "../../api/account.ts";
import type { HomeAcademy, StudentHomeService } from "../../api/studentHome.ts";
import type { StudentId, StudentIdsService } from "../../api/studentIds.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import type { PreferencesStore } from "../settings/preferences.ts";

export type ProfileAcademyCard = Readonly<{
  id: string;
  name: string;
  access: AcademyAccess;
  bannerArtwork: string | null;
  bannerColor: string | null;
  trackName: string | null;
  groupName: string | null;
  hasId: boolean;
  startYear: number | null;
  recordName: string | null;
  levelName: string | null;
}>;

export type ProfilePhase = "loading" | "ready" | "failed" | "blocked";

export function academyCardSubtitle(card: ProfileAcademyCard): string | null {
  if (card.access === "suspended") return "Online access suspended";
  if (card.access === "not_started") return "Registered";
  if (card.access === "no_current_year") return "No active academic year";
  const parts = [card.trackName, card.groupName].filter((part): part is string => Boolean(part && part.trim()));
  return parts.length ? parts.join(" · ") : null;
}

export class ProfileModel extends Model {
  phase: ProfilePhase = "loading";
  refreshing = false;
  account: StudentAccount | null = null;
  academies: readonly ProfileAcademyCard[] = [];
  error: string | null = null;
  refreshError: string | null = null;

  private readonly service: AccountService;
  private readonly academiesService: AcademiesService | null;
  private readonly idsService: StudentIdsService | null;
  private readonly homeService: StudentHomeService | null;
  private readonly preferences: PreferencesStore;
  private readonly scope: AccountScope;
  private readonly onChanged?: () => void;
  private readonly request = new LatestRequest();
  private disposed = false;

  constructor(options: {
    service: AccountService;
    academies: AcademiesService | null;
    ids: StudentIdsService | null;
    home?: StudentHomeService | null;
    preferences: PreferencesStore;
    scope: AccountScope;
    onChanged?: () => void;
  }) {
    super();
    this.service = options.service;
    this.academiesService = options.academies;
    this.idsService = options.ids;
    this.homeService = options.home ?? null;
    this.preferences = options.preferences;
    this.scope = options.scope;
    this.onChanged = options.onChanged;
  }

  start(): void {
    void this.load(false);
  }

  refresh(): void {
    if (this.phase === "loading") return;
    void this.load(this.phase === "ready");
  }

  retry(): void {
    this.phase = "loading";
    this.error = null;
    this.changed();
    void this.load(false);
  }

  applyNames(updated: UpdatedNames): void {
    if (!this.account) return;
    this.account = { ...this.account, ...updated };
    this.changed();
    this.onChanged?.();
  }

  applyAvatar(avatar: AvatarInfo): void {
    if (!this.account) return;
    this.account = { ...this.account, ...avatar };
    this.changed();
    this.onChanged?.();
  }

  applyPhones(loginPhone: string | null, parentPhone: string | null): void {
    if (!this.account) return;
    this.account = { ...this.account, loginPhone, parentPhone, parentVerified: Boolean(parentPhone) };
    this.changed();
    this.onChanged?.();
  }

  dispose(): void {
    this.disposed = true;
    this.request.cancel();
  }

  private async load(isRefresh: boolean): Promise<void> {
    if (this.disposed || !this.scope.isActive) return;
    const ticket = this.request.begin();
    if (isRefresh) {
      this.refreshing = true;
      this.refreshError = null;
      this.changed();
    }
    const call = { scope: this.scope, signal: ticket.signal };
    const [accountRes, academiesRes, idsRes, homeRes] = await Promise.all([
      this.service.read(call),
      this.academiesService ? this.academiesService.list(call) : Promise.resolve(null),
      this.idsService ? this.idsService.list(call) : Promise.resolve(null),
      this.homeService ? this.homeService.read({ ...call, academyId: null }) : Promise.resolve(null),
    ]);
    if (this.disposed || !this.scope.isActive || !ticket.isCurrent()) return;
    this.refreshing = false;

    if (!accountRes.ok) {
      if (accountRes.error.kind === "cancelled" || accountRes.error.kind === "unauthenticated") return;
      if (accountRes.error.kind === "student_required") {
        this.phase = "blocked";
        this.account = null;
        this.academies = [];
        this.error = "This app is for student accounts only.";
        this.changed();
        return;
      }
      if (isRefresh && this.account) {
        this.refreshError = accountRes.error.message;
      } else {
        this.phase = "failed";
        this.error = accountRes.error.message;
      }
      this.changed();
      return;
    }

    this.account = accountRes.value;
    this.preferences.applyServer(this.scope, accountRes.value.preferences);

    const idByAcademy = new Map<string, StudentId>();
    if (idsRes?.ok) {
      for (const item of idsRes.value) idByAcademy.set(item.academy.id.toLowerCase(), item);
    }
    const homeByAcademy = new Map<string, HomeAcademy>();
    if (homeRes?.ok) {
      for (const item of homeRes.value.academies) homeByAcademy.set(item.id.toLowerCase(), item);
    }

    if (academiesRes?.ok) {
      this.academies = academiesRes.value.map((academy) => {
        const key = academy.id.toLowerCase();
        const id = idByAcademy.get(key);
        const homeAcademy = homeByAcademy.get(key);
        return {
          id: academy.id,
          name: id?.academy.name ?? homeAcademy?.name ?? academy.name,
          access: id?.access ?? homeAcademy?.access ?? academy.access,
          bannerArtwork: id?.academy.bannerArtwork?.trim() || homeAcademy?.bannerArtwork?.trim() || null,
          bannerColor: id?.academy.bannerColor?.trim() || homeAcademy?.bannerColor?.trim() || null,
          trackName: id?.details.trackName ?? null,
          groupName: id?.details.groupName ?? null,
          hasId: Boolean(id),
          startYear: id?.startYear ?? null,
          recordName: id?.record.fullName ?? null,
          levelName: id?.record.levelName ?? null,
        };
      });
    } else if (idsRes?.ok) {
      this.academies = idsRes.value.map((id) => {
        const homeAcademy = homeByAcademy.get(id.academy.id.toLowerCase());
        return {
          id: id.academy.id,
          name: id.academy.name,
          access: id.access,
          bannerArtwork: id.academy.bannerArtwork ?? homeAcademy?.bannerArtwork ?? null,
          bannerColor: id.academy.bannerColor ?? homeAcademy?.bannerColor ?? null,
          trackName: id.details.trackName,
          groupName: id.details.groupName,
          hasId: true,
          startYear: id.startYear,
          recordName: id.record.fullName,
          levelName: id.record.levelName,
        };
      });
    }

    this.phase = "ready";
    this.error = null;
    this.refreshError = null;
    this.changed();
  }
}
