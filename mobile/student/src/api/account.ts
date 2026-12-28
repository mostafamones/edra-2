import type { AuthAuthority } from "../auth/authority.ts";
import type { AccountScope } from "../core/scope.ts";
import { ApiError, type ApiClient, type Fetch } from "./client.ts";
import { read, UUID } from "./publicClient.ts";

/**
 * Global student account contract (`/api/v1/student/account*`, web/docs/api/student-account.md):
 * identity, names, avatar upload/removal with opaque version checks, account deletion, preferences,
 * verified phone-number changes (account-contact) and verified password changes (account-password).
 */

export const TIME_FORMATS = ["12h", "24h"] as const;
export type TimeFormat = (typeof TIME_FORMATS)[number];

export const REMINDER_MINUTES = [0, 15, 30, 60] as const;
export type ReminderMinutes = (typeof REMINDER_MINUTES)[number];

export const ACCOUNT_PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export type AccountPlaybackSpeed = (typeof ACCOUNT_PLAYBACK_SPEEDS)[number];

export type ServerPreferences = Readonly<{
  timeFormat: TimeFormat;
  autoAdvance: boolean;
  playbackSpeed: AccountPlaybackSpeed;
  pushClasses: boolean;
  pushAssignments: boolean;
  pushExams: boolean;
  pushAnnouncements: boolean;
  classReminderMinutes: ReminderMinutes;
  saveRecentSearches: boolean;
}>;

export type ServerPreferencesPatch = Partial<ServerPreferences>;

export type StudentAccount = Readonly<{
  userId: string;
  fullName: string | null;
  displayName: string | null;
  name: string | null;
  avatarUrl: string | null;
  avatarExpiresAt: string | null;
  avatarVersion: string | null;
  loginPhone: string | null;
  parentPhone: string | null;
  parentVerified: boolean;
  levelId: string | null;
  levelLabel: string | null;
  preferences: ServerPreferences;
}>;

export type AvatarInfo = Readonly<{
  avatarUrl: string | null;
  avatarExpiresAt: string | null;
  avatarVersion: string | null;
}>;

export type UpdatedNames = Readonly<{
  fullName: string;
  displayName: string | null;
  name: string | null;
}>;

export type ContactPurpose = "login_phone" | "parent_phone";
export type ContactStage = "old" | "new" | "verified";

export type ContactOperation = Readonly<{
  id: string;
  purpose: ContactPurpose;
  stage: ContactStage;
  newPhone: string;
  recipientLast4: string;
  codeSent: boolean;
  expiresAt: string | null;
  retryAt: string | null;
}>;

export type ContactsSnapshot = Readonly<{
  loginPhone: string | null;
  parentPhone: string | null;
  operations: readonly ContactOperation[];
}>;

export type ContactAction =
  | Readonly<{ action: "start"; purpose: ContactPurpose; phone: string }>
  | Readonly<{ action: "resend"; operationId: string }>
  | Readonly<{ action: "verify"; operationId: string; code: string }>
  | Readonly<{ action: "complete"; operationId: string }>
  | Readonly<{ action: "cancel"; operationId: string }>;

export type ContactActionValue =
  | Readonly<{ kind: "operation"; operation: ContactOperation; sendError: string | null }>
  | Readonly<{ kind: "completed" }>
  | Readonly<{ kind: "canceled" }>;

export type PasswordChallenge = Readonly<{
  id: string;
  phoneLast4: string;
  expiresAt: string;
  retryAt: string;
}>;

export type PasswordAction =
  | Readonly<{ action: "request" }>
  | Readonly<{ action: "verify"; challengeId: string; code: string }>
  | Readonly<{ action: "complete"; challengeId: string; password: string }>
  | Readonly<{ action: "cancel"; challengeId: string }>;

export type PasswordActionValue =
  | Readonly<{ kind: "challenge"; challenge: PasswordChallenge }>
  | Readonly<{ kind: "verified" }>
  | Readonly<{ kind: "changed" }>
  | Readonly<{ kind: "canceled" }>;

export type AccountCall = Readonly<{ scope: AccountScope; signal?: AbortSignal }>;

export type AccountFailure = Readonly<{
  kind:
    | "unauthenticated"
    | "student_required"
    | "invalid"
    | "conflict"
    | "rate_limited"
    | "network"
    | "unavailable"
    | "cancelled";
  code: string | null;
  reason: string | null;
  message: string;
  retryAt: string | null;
  fieldErrors: Readonly<{ fullName?: string; displayName?: string }> | null;
  currentAvatar: AvatarInfo | null;
}>;

export type AccountResult<T> = Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: AccountFailure }>;

export interface AccountService {
  read(call: AccountCall): Promise<AccountResult<StudentAccount>>;
  updateNames(input: Readonly<{ fullName: string; displayName: string | null }>, call: AccountCall): Promise<AccountResult<UpdatedNames>>;
  uploadAvatar(input: Readonly<{ uri: string; mime: string; expected: string | null }>, call: AccountCall): Promise<AccountResult<AvatarInfo>>;
  removeAvatar(expected: string | null, call: AccountCall): Promise<AccountResult<AvatarInfo>>;
  updatePreferences(patch: ServerPreferencesPatch, call: AccountCall): Promise<AccountResult<ServerPreferences>>;
  deleteAccount(confirmation: string, call: AccountCall): Promise<AccountResult<Readonly<{ deleted: true }>>>;
  contactsStatus(call: AccountCall): Promise<AccountResult<ContactsSnapshot>>;
  contactAction(action: ContactAction, call: AccountCall): Promise<AccountResult<ContactActionValue>>;
  passwordAction(action: PasswordAction, call: AccountCall): Promise<AccountResult<PasswordActionValue>>;
  refreshSession(): Promise<void>;
}

const nullable = <T>(value: unknown, decode: (v: unknown) => T): T | null =>
  value === null || value === undefined ? null : decode(value);

const bool = (value: unknown): boolean => {
  if (typeof value !== "boolean") throw new TypeError("boolean expected");
  return value;
};

const safeAvatarUrl = (value: unknown): string | null =>
  nullable(value, (v) => read.string(v, /^(https:\/\/|data:image\/)/));

export function decodePreferences(json: unknown): ServerPreferences {
  const body = read.object(json);
  const speed = typeof body.playback_speed === "number" ? body.playback_speed : Number(body.playback_speed);
  if (!(ACCOUNT_PLAYBACK_SPEEDS as readonly number[]).includes(speed)) throw new TypeError("invalid playback_speed");
  const reminder = body.class_reminder_minutes;
  if (typeof reminder !== "number" || !(REMINDER_MINUTES as readonly number[]).includes(reminder)) {
    throw new TypeError("invalid class_reminder_minutes");
  }
  return {
    timeFormat: read.oneOf(body.time_format, TIME_FORMATS),
    autoAdvance: bool(body.auto_advance),
    playbackSpeed: speed as AccountPlaybackSpeed,
    pushClasses: bool(body.push_classes),
    pushAssignments: bool(body.push_assignments),
    pushExams: bool(body.push_exams),
    pushAnnouncements: bool(body.push_announcements),
    classReminderMinutes: reminder as ReminderMinutes,
    saveRecentSearches: bool(body.save_recent_searches),
  };
}

export function decodeAvatarInfo(json: unknown): AvatarInfo {
  const body = read.object(json);
  return {
    avatarUrl: safeAvatarUrl(body.avatar_url),
    avatarExpiresAt: nullable(body.avatar_expires_at, read.string),
    avatarVersion: nullable(body.avatar_version, read.string),
  };
}

export function decodeStudentAccount(json: unknown): StudentAccount {
  const body = read.object(json);
  return {
    userId: read.string(body.user_id, UUID),
    fullName: nullable(body.full_name, read.string),
    displayName: nullable(body.display_name, read.string),
    name: nullable(body.name, read.string),
    ...decodeAvatarInfo(body),
    loginPhone: nullable(body.login_phone, read.string),
    parentPhone: nullable(body.parent_phone, read.string),
    parentVerified: bool(body.parent_verified),
    levelId: nullable(body.level_id, read.string),
    levelLabel: nullable(body.level_label, read.string),
    preferences: decodePreferences(body.preferences),
  };
}

function decodeContactOperation(json: unknown): ContactOperation {
  const body = read.object(json);
  return {
    id: read.string(body.id, UUID),
    purpose: read.oneOf(body.purpose, ["login_phone", "parent_phone"] as const),
    stage: read.oneOf(body.stage, ["old", "new", "verified"] as const),
    newPhone: read.string(body.new_phone),
    recipientLast4: read.string(body.recipient_last4),
    codeSent: bool(body.code_sent),
    expiresAt: nullable(body.expires_at, read.string),
    retryAt: nullable(body.retry_at, read.string),
  };
}

export function decodeContactsSnapshot(json: unknown): ContactsSnapshot {
  const body = read.object(json);
  if (!Array.isArray(body.operations)) throw new TypeError("operations expected");
  return {
    loginPhone: nullable(body.login_phone, read.string),
    parentPhone: nullable(body.parent_phone, read.string),
    operations: body.operations.map(decodeContactOperation),
  };
}

export function decodeContactActionValue(json: unknown): ContactActionValue {
  const body = read.object(json);
  if (body.completed === true) return { kind: "completed" };
  if (body.canceled === true) return { kind: "canceled" };
  return {
    kind: "operation",
    operation: decodeContactOperation(body.operation),
    sendError: nullable(body.send_error, read.string),
  };
}

export function decodePasswordActionValue(json: unknown): PasswordActionValue {
  const body = read.object(json);
  if (body.verified === true) return { kind: "verified" };
  if (body.changed === true) return { kind: "changed" };
  if (body.canceled === true) return { kind: "canceled" };
  const ch = read.object(body.challenge);
  return {
    kind: "challenge",
    challenge: {
      id: read.string(ch.id, UUID),
      phoneLast4: read.string(ch.phone_last4),
      expiresAt: read.string(ch.expires_at),
      retryAt: read.string(ch.retry_at),
    },
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function accountFailureOf(error: unknown): Readonly<{ ok: false; error: AccountFailure }> {
  const base: AccountFailure = {
    kind: "network",
    code: null,
    reason: null,
    message: "Couldn’t reach Edra. Check your connection and try again.",
    retryAt: null,
    fieldErrors: null,
    currentAvatar: null,
  };
  if (!(error instanceof ApiError)) return { ok: false, error: base };
  const f = error.failure;
  const details = asRecord(f?.details);
  const reason = typeof details?.reason === "string" ? details.reason : null;
  const retryAt = typeof details?.retry_at === "string" ? details.retry_at : null;
  const rawFields = asRecord(details?.field_errors);
  const fieldErrors = rawFields
    ? {
        fullName: typeof rawFields.full_name === "string" ? rawFields.full_name : undefined,
        displayName: typeof rawFields.display_name === "string" ? rawFields.display_name : undefined,
      }
    : null;
  let currentAvatar: AvatarInfo | null = null;
  if (details?.current) {
    try {
      currentAvatar = decodeAvatarInfo(details.current);
    } catch {
      currentAvatar = null;
    }
  }
  const common = {
    code: f?.code ?? null,
    reason,
    message: f?.message ?? "Something went wrong. Try again.",
    retryAt,
    fieldErrors,
    currentAvatar,
  };
  switch (error.kind) {
    case "cancelled":
      return { ok: false, error: { ...common, kind: "cancelled", message: "" } };
    case "network":
      return { ok: false, error: base };
    case "unauthenticated":
      return { ok: false, error: { ...common, kind: "unauthenticated", message: "Your session has ended. Sign in again." } };
    case "forbidden":
      return {
        ok: false,
        error: {
          ...common,
          kind: f?.code === "STUDENT_ACCOUNT_REQUIRED" ? "student_required" : "unavailable",
        },
      };
    case "unreadable":
      return { ok: false, error: { ...common, kind: "unavailable", message: "Unexpected response from the server." } };
    case "rejected": {
      if (f?.status === 429 || f?.code === "THROTTLED") return { ok: false, error: { ...common, kind: "rate_limited" } };
      if (f?.status === 409) return { ok: false, error: { ...common, kind: "conflict" } };
      if (f && (f.status === 400 || f.status === 413 || f.status === 422)) return { ok: false, error: { ...common, kind: "invalid" } };
      return { ok: false, error: { ...common, kind: "unavailable" } };
    }
  }
}

export class ApiAccountService implements AccountService {
  private readonly api: ApiClient;
  private readonly origin: string;
  private readonly auth: Pick<AuthAuthority, "accessToken">;
  private readonly fetch: Fetch;
  private readonly onUnauthenticated: (scope: AccountScope) => void;
  private readonly readFileBytes?: (uri: string) => Promise<Uint8Array>;

  constructor(options: {
    api: ApiClient;
    origin: string;
    auth: Pick<AuthAuthority, "accessToken">;
    fetch: Fetch;
    onUnauthenticated: (scope: AccountScope) => void;
    readFileBytes?: (uri: string) => Promise<Uint8Array>;
  }) {
    this.api = options.api;
    this.origin = options.origin.replace(/\/+$/, "");
    this.auth = options.auth;
    this.fetch = options.fetch;
    this.onUnauthenticated = options.onUnauthenticated;
    this.readFileBytes = options.readFileBytes;
  }

  async read(call: AccountCall): Promise<AccountResult<StudentAccount>> {
    try {
      const value = await this.api.get("api/v1/student/account", { ...call, decode: decodeStudentAccount });
      return { ok: true, value };
    } catch (error) {
      return accountFailureOf(error);
    }
  }

  async updateNames(input: Readonly<{ fullName: string; displayName: string | null }>, call: AccountCall): Promise<AccountResult<UpdatedNames>> {
    try {
      const value = await this.api.patch(
        "api/v1/student/account",
        { full_name: input.fullName, display_name: input.displayName },
        this.api.newIdempotencyKey(),
        {
          ...call,
          decode: (json) => {
            const body = read.object(json);
            return {
              fullName: read.string(body.full_name),
              displayName: nullable(body.display_name, read.string),
              name: nullable(body.name, read.string),
            };
          },
        },
      );
      return { ok: true, value };
    } catch (error) {
      return accountFailureOf(error);
    }
  }

  async uploadAvatar(input: Readonly<{ uri: string; mime: string; expected: string | null }>, call: AccountCall): Promise<AccountResult<AvatarInfo>> {
    const attempt = async (forceRefresh: boolean): Promise<Response> => {
      if (call.signal?.aborted || !call.scope.isActive) throw new ApiError("cancelled");
      const token = await this.auth.accessToken(forceRefresh);
      if (call.signal?.aborted || !call.scope.isActive) throw new ApiError("cancelled");
      const ext = input.mime === "image/png" ? "png" : input.mime === "image/webp" ? "webp" : "jpg";
      const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: "application/json" };
      let body: BodyInit;
      if (this.readFileBytes) {
        // expo/fetch does not serialize legacy RN `{ uri, type, name }` FormData objects.
        const fileBytes = await this.readFileBytes(input.uri);
        if (call.signal?.aborted || !call.scope.isActive) throw new ApiError("cancelled");
        const boundary = `----edra-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
        const encoder = new TextEncoder();
        const parts: Uint8Array[] = [
          encoder.encode(
            `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="avatar.${ext}"\r\nContent-Type: ${input.mime}\r\n\r\n`,
          ),
          fileBytes,
          encoder.encode("\r\n"),
        ];
        if (input.expected !== null) {
          parts.push(
            encoder.encode(
              `--${boundary}\r\nContent-Disposition: form-data; name="expected"\r\n\r\n${input.expected}\r\n`,
            ),
          );
        }
        parts.push(encoder.encode(`--${boundary}--\r\n`));
        const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
        const combined = new Uint8Array(total);
        let offset = 0;
        for (const part of parts) {
          combined.set(part, offset);
          offset += part.byteLength;
        }
        headers["Content-Type"] = `multipart/form-data; boundary=${boundary}`;
        body = combined;
      } else {
        const form = new FormData();
        form.append("file", { uri: input.uri, type: input.mime, name: `avatar.${ext}` } as unknown as Blob);
        if (input.expected !== null) form.append("expected", input.expected);
        body = form;
      }
      const controller = new AbortController();
      const abort = () => controller.abort();
      call.signal?.addEventListener("abort", abort, { once: true });
      call.scope.signal.addEventListener("abort", abort, { once: true });
      const timer = setTimeout(abort, 30_000);
      try {
        return await this.fetch(`${this.origin}/api/v1/student/account/avatar`, {
          method: "POST",
          headers,
          body,
          credentials: "omit",
          redirect: "error",
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
        call.signal?.removeEventListener("abort", abort);
        call.scope.signal.removeEventListener("abort", abort);
      }
    };

    try {
      let response: Response;
      try {
        response = await attempt(false);
        if (response.status === 401) response = await attempt(true);
      } catch (error) {
        if (error instanceof ApiError) return accountFailureOf(error);
        if (call.signal?.aborted || !call.scope.isActive) return accountFailureOf(new ApiError("cancelled"));
        if (__DEV__) console.warn("[avatar upload] network error:", error instanceof Error ? `${error.name}: ${error.message}` : String(error));
        return accountFailureOf(new ApiError("network"));
      }
      if (call.signal?.aborted || !call.scope.isActive) return accountFailureOf(new ApiError("cancelled"));
      const text = await response.text();
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      if (response.ok) {
        try {
          return { ok: true, value: decodeAvatarInfo(json) };
        } catch (error) {
          if (__DEV__) console.warn("[avatar upload] decode error:", error instanceof Error ? error.message : String(error));
          return { ok: false, error: { kind: "unavailable", code: null, reason: null, message: "Couldn’t upload your picture. Try again.", retryAt: null, fieldErrors: null, currentAvatar: null } };
        }
      }
      const parsed = asRecord(json);
      const err = asRecord(parsed?.error);
      if (__DEV__) console.warn("[avatar upload] HTTP", response.status, typeof err?.code === "string" ? err.code : "no-code");
      const failure = {
        status: response.status,
        code: typeof err?.code === "string" ? err.code : "UNCODED_ERROR",
        message: typeof err?.message === "string" ? err.message : "Couldn’t upload your picture. Try again.",
        requestId: typeof err?.request_id === "string" ? err.request_id : null,
        retryAfter: null,
        details: err?.details ?? null,
      };
      if (response.status === 401) {
        if (call.scope.isActive) this.onUnauthenticated(call.scope);
        return accountFailureOf(new ApiError("unauthenticated", { failure }));
      }
      return accountFailureOf(new ApiError(response.status === 403 ? "forbidden" : "rejected", { failure }));
    } catch (error) {
      if (error instanceof ApiError) return accountFailureOf(error);
      if (call.signal?.aborted || !call.scope.isActive) return accountFailureOf(new ApiError("cancelled"));
      if (__DEV__) console.warn("[avatar upload] unexpected error:", error instanceof Error ? `${error.name}: ${error.message}` : String(error));
      return { ok: false, error: { kind: "unavailable", code: null, reason: null, message: "Couldn’t upload your picture. Try again.", retryAt: null, fieldErrors: null, currentAvatar: null } };
    }
  }

  async removeAvatar(expected: string | null, call: AccountCall): Promise<AccountResult<AvatarInfo>> {
    try {
      const value = await this.api.delete("api/v1/student/account/avatar", this.api.newIdempotencyKey(), {
        ...call,
        query: expected ? { expected } : undefined,
        decode: decodeAvatarInfo,
      });
      return { ok: true, value };
    } catch (error) {
      return accountFailureOf(error);
    }
  }

  async updatePreferences(patch: ServerPreferencesPatch, call: AccountCall): Promise<AccountResult<ServerPreferences>> {
    const body: Record<string, unknown> = {};
    if (patch.timeFormat !== undefined) body.time_format = patch.timeFormat;
    if (patch.autoAdvance !== undefined) body.auto_advance = patch.autoAdvance;
    if (patch.playbackSpeed !== undefined) body.playback_speed = patch.playbackSpeed;
    if (patch.pushClasses !== undefined) body.push_classes = patch.pushClasses;
    if (patch.pushAssignments !== undefined) body.push_assignments = patch.pushAssignments;
    if (patch.pushExams !== undefined) body.push_exams = patch.pushExams;
    if (patch.pushAnnouncements !== undefined) body.push_announcements = patch.pushAnnouncements;
    if (patch.classReminderMinutes !== undefined) body.class_reminder_minutes = patch.classReminderMinutes;
    if (patch.saveRecentSearches !== undefined) body.save_recent_searches = patch.saveRecentSearches;
    try {
      const value = await this.api.patch("api/v1/student/account/preferences", body, this.api.newIdempotencyKey(), {
        ...call,
        decode: (json) => decodePreferences(read.object(json).preferences),
      });
      return { ok: true, value };
    } catch (error) {
      return accountFailureOf(error);
    }
  }

  async deleteAccount(confirmation: string, call: AccountCall): Promise<AccountResult<Readonly<{ deleted: true }>>> {
    try {
      await this.api.post("api/v1/student/account/deletion", { confirmation }, this.api.newIdempotencyKey(), {
        ...call,
        decode: (json) => {
          if (read.object(json).deleted !== true) throw new TypeError("deleted expected");
          return { deleted: true as const };
        },
      });
      return { ok: true, value: { deleted: true } };
    } catch (error) {
      return accountFailureOf(error);
    }
  }

  async contactsStatus(call: AccountCall): Promise<AccountResult<ContactsSnapshot>> {
    try {
      const value = await this.api.get("api/v1/student/account/contacts", { ...call, decode: decodeContactsSnapshot });
      return { ok: true, value };
    } catch (error) {
      return accountFailureOf(error);
    }
  }

  async contactAction(action: ContactAction, call: AccountCall): Promise<AccountResult<ContactActionValue>> {
    const body =
      action.action === "start"
        ? { action: "start", purpose: action.purpose, phone: action.phone }
        : action.action === "verify"
          ? { action: "verify", operation_id: action.operationId, code: action.code }
          : { action: action.action, operation_id: action.operationId };
    try {
      const value = await this.api.post("api/v1/student/account/contacts", body, this.api.newIdempotencyKey(), {
        ...call,
        decode: decodeContactActionValue,
      });
      return { ok: true, value };
    } catch (error) {
      return accountFailureOf(error);
    }
  }

  async passwordAction(action: PasswordAction, call: AccountCall): Promise<AccountResult<PasswordActionValue>> {
    const body =
      action.action === "request"
        ? { action: "request" }
        : action.action === "verify"
          ? { action: "verify", challenge_id: action.challengeId, code: action.code }
          : action.action === "complete"
            ? { action: "complete", challenge_id: action.challengeId, password: action.password }
            : { action: "cancel", challenge_id: action.challengeId };
    try {
      const value = await this.api.post("api/v1/student/account/password", body, this.api.newIdempotencyKey(), {
        ...call,
        decode: decodePasswordActionValue,
      });
      return { ok: true, value };
    } catch (error) {
      return accountFailureOf(error);
    }
  }

  async refreshSession(): Promise<void> {
    await this.auth.accessToken(true).catch(() => {});
  }
}

export function displayPhone(phone: string | null): string | null {
  return phone ? phone.replace(/^\+20/, "0") : null;
}

export const DELETE_CONFIRMATION = "delete my account";

export const OLD_NUMBER_UNREACHABLE = "If you can’t receive codes on your current number, it can’t be changed here.";

const REASON_MESSAGES: Record<string, string> = {
  invalid_phone: "Enter a valid Egyptian mobile number.",
  same_phone: "This is already your current number.",
  phone_taken: "This number is already used by another account.",
  parent_phone: "Your login phone can’t be your parent’s phone.",
  account_phone: "Your parent’s phone can’t be your login phone.",
  phone_unverified: "Your account phone isn’t verified.",
  not_student: "Parent phone is available for student accounts only.",
  cooldown: "Wait a moment before requesting another code.",
  rate_limited: "Too many codes were requested. Try again later.",
  delivery_failed: "Couldn’t send the code. Try again.",
  delivery_unavailable: "Couldn’t send the code. Try again later.",
  invalid_code: "That code is incorrect.",
  expired: "This code has expired. Request a new one.",
  unsent: "Request a code first.",
  locked: "Too many attempts. Start again.",
  used: "This verification has ended. Start again.",
  invalid: "This verification has ended. Start again.",
  ended: "This change has ended. Start again.",
  stale: "Your contact changed elsewhere. Start again.",
  busy: "This change is already in progress. Try again in a moment.",
  unverified: "Verify the code first.",
  commit_failed: "Couldn’t save your new number. Try again.",
  uncertain: "We couldn’t confirm whether this changed. Reload to check.",
  invalid_password: "Password must contain at least 8 characters.",
  owner_must_transfer: "Transfer or delete the academies you own first.",
};

export function failureMessage(failure: AccountFailure): string {
  if (failure.reason && failure.reason !== "password_rejected" && REASON_MESSAGES[failure.reason]) {
    return REASON_MESSAGES[failure.reason]!;
  }
  return failure.message || "Something went wrong. Try again.";
}

export function endsContactOperation(reason: string | null): boolean {
  return Boolean(
    reason &&
      ["locked", "stale", "used", "invalid", "ended", "phone_taken", "parent_phone", "account_phone", "same_phone", "session_inactive", "not_authenticated"].includes(reason),
  );
}

export function endsPasswordChallenge(reason: string | null): boolean {
  return Boolean(reason && ["expired", "locked", "used", "invalid", "session_inactive", "not_authenticated"].includes(reason));
}
