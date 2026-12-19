import type { AcademiesService, AcademyDetail, ConnectedAcademy } from "../api/academies.ts";
import {
  DELETE_CONFIRMATION,
  type AccountCall,
  type AccountFailure,
  type AccountResult,
  type AccountService,
  type AvatarInfo,
  type ContactAction,
  type ContactActionValue,
  type ContactOperation,
  type ContactsSnapshot,
  type PasswordAction,
  type PasswordActionValue,
  type ServerPreferences,
  type ServerPreferencesPatch,
  type StudentAccount,
  type UpdatedNames,
} from "../api/account.ts";
import type { StudentId, StudentIdsService } from "../api/studentIds.ts";
import type { PushPermissionAdapter, PushPermissionStatus } from "../features/settings/pushPermission.ts";
import { PREVIEW_PROFILE, type PreviewProfileScenario } from "./samples.ts";

const USER_ID = "00000000-0000-4000-8000-000000007001";
const ACAD_1 = "00000000-0000-4000-8000-000000007101";
const ACAD_2 = "00000000-0000-4000-8000-000000007102";
const OP_ID = "00000000-0000-4000-8000-000000007201";
const CH_ID = "00000000-0000-4000-8000-000000007301";

function fail(partial: Partial<AccountFailure> & Pick<AccountFailure, "kind" | "message">): Readonly<{ ok: false; error: AccountFailure }> {
  return {
    ok: false,
    error: {
      code: null,
      reason: null,
      retryAt: null,
      fieldErrors: null,
      currentAvatar: null,
      ...partial,
    },
  };
}

export class PreviewAccountService implements AccountService {
  private account: StudentAccount;
  private operation: ContactOperation | null = null;
  private challengeVerified = false;
  private shouldFailRead: boolean;

  constructor(scenario: PreviewProfileScenario) {
    this.shouldFailRead = scenario === "profileError";
    this.account = {
      userId: USER_ID,
      fullName: PREVIEW_PROFILE.fullName,
      displayName: "Maya Hassan",
      name: "Maya Hassan",
      avatarUrl: null,
      avatarExpiresAt: null,
      avatarVersion: null,
      loginPhone: PREVIEW_PROFILE.loginPhone,
      parentPhone: PREVIEW_PROFILE.parentPhone,
      parentVerified: true,
      levelId: "secondary-2",
      levelLabel: PREVIEW_PROFILE.levelLabel,
      preferences: {
        timeFormat: "12h",
        autoAdvance: true,
        playbackSpeed: 1,
        pushClasses: true,
        pushAssignments: true,
        pushExams: true,
        pushAnnouncements: true,
        classReminderMinutes: 30,
        saveRecentSearches: true,
      },
    };
  }

  async read(_call: AccountCall): Promise<AccountResult<StudentAccount>> {
    if (this.shouldFailRead) {
      this.shouldFailRead = false;
      return fail({ kind: "network", message: "Couldn’t reach Edra. Check your connection and try again." });
    }
    return { ok: true, value: this.account };
  }

  async updateNames(input: Readonly<{ fullName: string; displayName: string | null }>): Promise<AccountResult<UpdatedNames>> {
    const name = input.displayName?.trim() || input.fullName.trim();
    this.account = { ...this.account, fullName: input.fullName, displayName: input.displayName, name };
    return { ok: true, value: { fullName: input.fullName, displayName: input.displayName, name } };
  }

  async uploadAvatar(input: Readonly<{ uri: string; mime: string; expected: string | null }>): Promise<AccountResult<AvatarInfo>> {
    if (input.expected !== this.account.avatarVersion) {
      return fail({ kind: "conflict", reason: "avatar_conflict", message: "Your picture was changed somewhere else." });
    }
    const version = `${Date.now().toString(16).padStart(32, "0")}`.slice(0, 32);
    const info: AvatarInfo = { avatarUrl: input.uri, avatarExpiresAt: new Date(Date.now() + 3600_000).toISOString(), avatarVersion: version };
    this.account = { ...this.account, ...info };
    return { ok: true, value: info };
  }

  async removeAvatar(expected: string | null): Promise<AccountResult<AvatarInfo>> {
    if (expected !== this.account.avatarVersion) {
      return fail({ kind: "conflict", reason: "avatar_conflict", message: "Your picture was changed somewhere else." });
    }
    const info: AvatarInfo = { avatarUrl: null, avatarExpiresAt: null, avatarVersion: null };
    this.account = { ...this.account, ...info };
    return { ok: true, value: info };
  }

  async updatePreferences(patch: ServerPreferencesPatch): Promise<AccountResult<ServerPreferences>> {
    const next: ServerPreferences = { ...this.account.preferences, ...patch };
    this.account = { ...this.account, preferences: next };
    return { ok: true, value: next };
  }

  async deleteAccount(confirmation: string): Promise<AccountResult<Readonly<{ deleted: true }>>> {
    if (confirmation.trim().toLowerCase() !== DELETE_CONFIRMATION) {
      return fail({ kind: "invalid", reason: "invalid_confirmation", message: `Type “${DELETE_CONFIRMATION}” to confirm.` });
    }
    return { ok: true, value: { deleted: true } };
  }

  async contactsStatus(): Promise<AccountResult<ContactsSnapshot>> {
    return {
      ok: true,
      value: {
        loginPhone: this.account.loginPhone,
        parentPhone: this.account.parentPhone,
        operations: this.operation ? [this.operation] : [],
      },
    };
  }

  async contactAction(action: ContactAction): Promise<AccountResult<ContactActionValue>> {
    const retryAt = new Date(Date.now() + 15_000).toISOString();
    const expiresAt = new Date(Date.now() + 300_000).toISOString();
    if (action.action === "start") {
      const current = action.purpose === "login_phone" ? this.account.loginPhone : this.account.parentPhone;
      if (action.phone === current) return fail({ kind: "invalid", reason: "same_phone", message: "This is already your current number." });
      this.operation = {
        id: OP_ID,
        purpose: action.purpose,
        stage: "old",
        newPhone: action.phone,
        recipientLast4: (current ?? "0000").slice(-4),
        codeSent: true,
        expiresAt,
        retryAt,
      };
      return { ok: true, value: { kind: "operation", operation: this.operation, sendError: null } };
    }
    if (!this.operation || action.operationId !== this.operation.id) {
      return fail({ kind: "invalid", reason: "ended", message: "This change has ended." });
    }
    if (action.action === "cancel") {
      this.operation = null;
      return { ok: true, value: { kind: "canceled" } };
    }
    if (action.action === "resend") {
      this.operation = { ...this.operation, retryAt, expiresAt };
      return { ok: true, value: { kind: "operation", operation: this.operation, sendError: null } };
    }
    if (action.action === "verify") {
      if (action.code !== PREVIEW_PROFILE.code) {
        return fail({ kind: "invalid", reason: "invalid_code", message: "That code is incorrect." });
      }
      if (this.operation.stage === "old") {
        this.operation = {
          ...this.operation,
          stage: "new",
          recipientLast4: this.operation.newPhone.slice(-4),
          retryAt,
          expiresAt,
        };
        return { ok: true, value: { kind: "operation", operation: this.operation, sendError: null } };
      }
      if (this.operation.purpose === "login_phone") {
        this.account = { ...this.account, loginPhone: this.operation.newPhone };
      } else {
        this.account = { ...this.account, parentPhone: this.operation.newPhone };
      }
      this.operation = null;
      return { ok: true, value: { kind: "completed" } };
    }
    this.operation = null;
    return { ok: true, value: { kind: "completed" } };
  }

  async passwordAction(action: PasswordAction): Promise<AccountResult<PasswordActionValue>> {
    const retryAt = new Date(Date.now() + 15_000).toISOString();
    const expiresAt = new Date(Date.now() + 300_000).toISOString();
    if (action.action === "request") {
      this.challengeVerified = false;
      return {
        ok: true,
        value: {
          kind: "challenge",
          challenge: { id: CH_ID, phoneLast4: (this.account.loginPhone ?? "0000").slice(-4), expiresAt, retryAt },
        },
      };
    }
    if (action.action === "cancel") {
      this.challengeVerified = false;
      return { ok: true, value: { kind: "canceled" } };
    }
    if (action.action === "verify") {
      if (action.code !== PREVIEW_PROFILE.code) {
        return fail({ kind: "invalid", reason: "invalid_code", message: "That code is incorrect." });
      }
      this.challengeVerified = true;
      return { ok: true, value: { kind: "verified" } };
    }
    if (!this.challengeVerified) return fail({ kind: "invalid", reason: "unverified", message: "Verify the code first." });
    this.challengeVerified = false;
    return { ok: true, value: { kind: "changed" } };
  }

  async refreshSession(): Promise<void> {}
}

export function previewProfileAcademies(scenario: PreviewProfileScenario): {
  academies: AcademiesService;
  ids: StudentIdsService;
} {
  if (scenario === "profileNoAcademy") {
    return {
      academies: { list: async () => ({ ok: true, value: [] }), detail: async () => ({ ok: false, error: "not_connected" }) },
      ids: { list: async () => ({ ok: true, value: [] }) },
    };
  }
  const secondAccess = scenario === "profileSuspended" ? ("suspended" as const) : ("active" as const);
  const list: ConnectedAcademy[] = [
    { id: ACAD_1, name: "Newton Academy", slug: "newton", access: "active", participationType: "in_person" },
    { id: ACAD_2, name: "Atlas English", slug: "atlas", access: secondAccess, participationType: "in_person" },
  ];
  const idList: StudentId[] = [
    {
      academy: { id: ACAD_1, name: "Newton Academy", slug: "newton", icon: "physics/orbit", bannerArtwork: "physics/orbit", bannerColor: "#13402B" },
      startYear: 2026,
      access: "active",
      record: { fullName: "Maya Hassan", levelName: "Second Secondary" },
      details: { trackName: "Physics", groupName: "Group B", participationType: "in_person" },
      studentCode: "PRV-1042",
      qrPayload: "PRV-1042",
    },
    {
      academy: { id: ACAD_2, name: "Atlas English", slug: "atlas", icon: "languages/open-book", bannerArtwork: "languages/open-book", bannerColor: "#2C1D4D" },
      startYear: 2026,
      access: secondAccess,
      record: { fullName: "Maya Hassan", levelName: "Second Secondary" },
      details: { trackName: "English", groupName: "Group A", participationType: "in_person" },
      studentCode: "PRV-2088",
      qrPayload: "PRV-2088",
    },
  ];
  const detail = async (id: string) => {
    const found = idList.find((x) => x.academy.id === id);
    if (!found) return { ok: false as const, error: "not_connected" as const };
    const value: AcademyDetail = {
      academy: { id: found.academy.id, name: found.academy.name, slug: found.academy.slug, icon: found.academy.icon },
      startYear: found.startYear,
      access: found.access,
      record: {
        fullName: found.record.fullName,
        levelName: found.record.levelName,
        trackName: found.details.trackName,
        groupName: found.details.groupName,
        participationType: found.details.participationType,
      },
    };
    return { ok: true as const, value };
  };
  return {
    academies: { list: async () => ({ ok: true, value: list }), detail },
    ids: { list: async () => ({ ok: true, value: idList }) },
  };
}

export function previewPushPermission(initial: PushPermissionStatus): PushPermissionAdapter {
  let status = initial;
  return {
    check: async () => status,
    request: async () => {
      status = "granted";
      return status;
    },
    openSettings: async () => {},
  };
}
