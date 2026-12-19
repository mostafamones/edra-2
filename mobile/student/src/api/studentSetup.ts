import { jwtClaims } from "../auth/jwt.ts";
import { normalizeEgyptianPhone } from "../auth/phone.ts";
import type { AccountScope } from "../core/scope.ts";
import { ApiError, apiPath, type ApiClient } from "./client.ts";
import { read, UUID } from "./publicClient.ts";

/**
 * Global student setup (`/api/v1/student/setup*`, web/docs/api/student-onboarding.md#student-setup). The
 * trusted service owns every decision: which step is next, whether a parent contact is verified and
 * whether the level is set. The app only routes by the answers and never infers a step itself.
 *
 * Implementations resolve every call with a `SetupResult` and never reject. Every request belongs to an
 * `AccountScope`; when it ends (sign-out, another account) the request is cancelled and its answer is
 * ignored. Phone numbers, links and codes stay out of logs, routes and storage.
 */

export const LEVEL_IDS = ["preparatory-1", "preparatory-2", "preparatory-3", "secondary-1", "secondary-2", "secondary-3"] as const;
export type LevelId = (typeof LEVEL_IDS)[number];
export type Stage = "preparatory" | "secondary";
export type SetupStep = "parent" | "level" | "join" | "done";
export type ParentMethod = "whatsapp_link" | "code";

export type SetupLevel = Readonly<{ id: LevelId; stage: Stage; label: string }>;

/** The latest WhatsApp-message parent link. The link itself is returned only when it is opened. */
export type ParentLinkStatus =
  | Readonly<{ status: "none" }>
  | Readonly<{
      status: "pending" | "verified" | "expired" | "locked" | "superseded";
      id: string;
      phone: string;
      expiresAt: string;
      retryAt: string;
    }>;

export type SetupStatus = Readonly<{
  nextStep: SetupStep;
  /** `phone` only once verified. */
  parent: Readonly<{ phone: string | null; verified: boolean }>;
  levelId: LevelId | null;
  connectedAcademyCount: number;
  /** WhatsApp link first when enabled; `code` is the fallback. */
  parentMethods: readonly ParentMethod[];
  /** `null` when the service couldn't read it. */
  parentLink: ParentLinkStatus | null;
  levels: readonly SetupLevel[];
}>;

/** A freshly opened parent link. `link` (a `https://wa.me/` URL) is kept in memory only. */
export type ParentLink = Readonly<{ id: string; phone: string; link: string; expiresAt: string; retryAt: string }>;

export type ParentCodeChallenge = Readonly<{ id: string; phone: string; expiresAt: string; retryAt: string }>;

/** The open code challenge, if any, and when another code may be sent. */
export type ParentCodeState = Readonly<{ challenge: ParentCodeChallenge | null; retryAt: string | null }>;

/**
 * - `unauthenticated`: 401 after the transport's one refresh; the session signs out.
 * - `student_required`: 403 `STUDENT_ACCOUNT_REQUIRED` (a staff account).
 * - `phone_unverified`: 403 `ACCOUNT_PHONE_UNVERIFIED`.
 * - `invalid_phone`: 400 `INVALID_REQUEST` on a phone body; `same_phone`: 422 `SAME_PHONE`.
 * - `setup_complete`: 409 `SETUP_COMPLETE`, reload setup. `link_unavailable`: 409 `PARENT_LINK_UNAVAILABLE`, use codes.
 * - `cooldown` / `rate_limited`: 429 `THROTTLED`, short or long `Retry-After`.
 * - `incorrect_code`: 422 `INVALID_CODE` (`incorrect`), try again. `code_ended`: `expired`, `locked` or `used`.
 * - `delivery_failed` (502), `unsupported_recipient` (422), `profile_incomplete` (409).
 * - `unavailable`: any other refusal or an unreadable answer. `network`: no answer was read.
 * - `cancelled`: the account scope or the caller ended the request; show nothing.
 */
export type SetupFailure =
  | "unauthenticated"
  | "student_required"
  | "phone_unverified"
  | "invalid_phone"
  | "same_phone"
  | "setup_complete"
  | "link_unavailable"
  | "cooldown"
  | "rate_limited"
  | "incorrect_code"
  | "code_ended"
  | "delivery_failed"
  | "unsupported_recipient"
  | "profile_incomplete"
  | "unavailable"
  | "network"
  | "cancelled";

export type SetupResult<T> =
  | Readonly<{ ok: true; value: T }>
  /** `retryAfter`: seconds the server asked to wait, when known. */
  | Readonly<{ ok: false; error: SetupFailure; retryAfter?: number }>;

export type SetupCall = Readonly<{ scope: AccountScope; signal?: AbortSignal }>;

export interface SetupService {
  readSetup(call: SetupCall): Promise<SetupResult<SetupStatus>>;
  openParentLink(phone: string, call: SetupCall): Promise<SetupResult<ParentLink>>;
  readParentLink(call: SetupCall): Promise<SetupResult<ParentLinkStatus>>;
  /** Idempotent; `false` when the link was already used, withdrawn or superseded. */
  withdrawParentLink(id: string, call: SetupCall): Promise<SetupResult<boolean>>;
  sendParentCode(phone: string, call: SetupCall): Promise<SetupResult<ParentCodeChallenge>>;
  readParentCode(call: SetupCall): Promise<SetupResult<ParentCodeState>>;
  verifyParentCode(id: string, code: string, call: SetupCall): Promise<SetupResult<null>>;
  /** Idempotent. */
  cancelParentCode(id: string, call: SetupCall): Promise<SetupResult<null>>;
  /** Idempotent for the same level. */
  chooseLevel(levelId: LevelId, call: SetupCall): Promise<SetupResult<null>>;
  /**
   * The signed-in account's own normalized phone, read from its access token, or `null`. Used only to
   * catch a parent number equal to the login number before asking the service, which decides anyway.
   */
  accountPhone(call: SetupCall): Promise<string | null>;
}

/** Only a `https://wa.me/` click-to-chat link is ever shared. */
export function isParentLink(link: string): boolean {
  return /^https:\/\/wa\.me\/\d{6,15}(\?[^\s#]*)?$/.test(link);
}

const PHONE = /^\+201[0125]\d{8}$/;
const STEPS = ["parent", "level", "join", "done"] as const;
const METHODS = ["whatsapp_link", "code"] as const;
const LINK_STATES = ["pending", "verified", "expired", "locked", "superseded"] as const;
const STAGES = ["preparatory", "secondary"] as const;
const CODE_REASONS_ENDED = new Set(["expired", "locked", "used"]);
/** Short `Retry-After` is the per-challenge cooldown (30 s links, 60 s codes); longer is the hourly limit. */
const COOLDOWN_MAX_SECONDS = 60;

const boolean = (value: unknown): boolean => {
  if (typeof value !== "boolean") throw new TypeError("boolean expected");
  return value;
};
const nullable = <T>(value: unknown, decode: (value: unknown) => T): T | null => (value === null || value === undefined ? null : decode(value));

export function decodeParentLinkStatus(json: unknown): ParentLinkStatus {
  const body = read.object(json);
  if (body.status === "none") return { status: "none" };
  return {
    status: read.oneOf(body.status, LINK_STATES),
    id: read.string(body.id, UUID),
    phone: read.string(body.phone, PHONE),
    expiresAt: read.time(body.expires_at),
    retryAt: read.time(body.retry_at),
  };
}

export function decodeSetup(json: unknown): SetupStatus {
  const body = read.object(json);
  const parent = read.object(body.parent);
  const count = body.connected_academy_count;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0) throw new TypeError("count expected");
  if (!Array.isArray(body.parent_methods) || !Array.isArray(body.levels)) throw new TypeError("array expected");
  const levels = body.levels.map((item) => {
    const level = read.object(item);
    return { id: read.oneOf(level.id, LEVEL_IDS), stage: read.oneOf(level.stage, STAGES), label: read.string(level.label) };
  });
  return {
    nextStep: read.oneOf(body.next_step, STEPS),
    parent: { phone: nullable(parent.phone, (value) => read.string(value)), verified: boolean(parent.verified) },
    levelId: nullable(body.level_id, (value) => read.oneOf(value, LEVEL_IDS)),
    connectedAcademyCount: count,
    parentMethods: body.parent_methods.map((value) => read.oneOf(value, METHODS)),
    parentLink: nullable(body.parent_link, decodeParentLinkStatus),
    levels,
  };
}

export function decodeParentLink(json: unknown): ParentLink {
  const body = read.object(json);
  const link = read.string(body.link);
  if (!isParentLink(link)) throw new TypeError("wa.me link expected");
  return {
    id: read.string(body.id, UUID),
    phone: read.string(body.phone, PHONE),
    link,
    expiresAt: read.time(body.expires_at),
    retryAt: read.time(body.retry_at),
  };
}

export function decodeCodeChallenge(json: unknown): ParentCodeChallenge {
  const body = read.object(json);
  return {
    id: read.string(body.id, UUID),
    phone: read.string(body.phone, PHONE),
    expiresAt: read.time(body.expires_at),
    retryAt: read.time(body.retry_at),
  };
}

export function decodeCodeState(json: unknown): ParentCodeState {
  const body = read.object(json);
  return { challenge: nullable(body.challenge, decodeCodeChallenge), retryAt: nullable(body.retry_at, read.time) };
}

/** Maps a transport error to a setup failure by status and stable code, never by message. */
export function setupFailureOf(error: unknown, body?: "phone"): { error: SetupFailure; retryAfter?: number } {
  if (!(error instanceof ApiError)) return { error: "network" };
  const failure = error.failure;
  switch (error.kind) {
    case "cancelled":
      return { error: "cancelled" };
    case "network":
      return { error: "network" };
    case "unauthenticated":
      return { error: "unauthenticated" };
    case "unreadable":
      return { error: "unavailable" };
    case "forbidden":
      if (failure?.code === "ACCOUNT_PHONE_UNVERIFIED") return { error: "phone_unverified" };
      return { error: failure?.code === "STUDENT_ACCOUNT_REQUIRED" ? "student_required" : "unavailable" };
    case "rejected":
      break;
  }
  if (!failure) return { error: "unavailable" };
  const retryAfter = failure.retryAfter ?? undefined;
  switch (failure.code) {
    case "THROTTLED":
      return {
        error: retryAfter !== undefined && retryAfter <= COOLDOWN_MAX_SECONDS ? "cooldown" : "rate_limited",
        ...(retryAfter !== undefined ? { retryAfter } : {}),
      };
    case "INVALID_REQUEST":
      return { error: body === "phone" ? "invalid_phone" : "unavailable" };
    case "SAME_PHONE":
      return { error: "same_phone" };
    case "SETUP_COMPLETE":
      return { error: "setup_complete" };
    case "PARENT_LINK_UNAVAILABLE":
      return { error: "link_unavailable" };
    case "INVALID_CODE": {
      const reason = isRecord(failure.details) ? failure.details.reason : null;
      return { error: typeof reason === "string" && CODE_REASONS_ENDED.has(reason) ? "code_ended" : "incorrect_code" };
    }
    case "DELIVERY_FAILED":
      return { error: "delivery_failed" };
    case "UNSUPPORTED_RECIPIENT":
      return { error: "unsupported_recipient" };
    case "PROFILE_INCOMPLETE":
      return { error: "profile_incomplete" };
    default:
      return { error: "unavailable" };
  }
}

export type ApiSetupDependencies = Readonly<{
  api: Pick<ApiClient, "get" | "post" | "put" | "delete" | "newIdempotencyKey">;
  /** The current access token (`AuthAuthority.accessToken(false)`), read only for `accountPhone`. */
  accessToken?: () => Promise<string>;
}>;

const ROOT = "api/v1/student/setup";

/**
 * The production `SetupService` over the scoped bearer `ApiClient`. Onboarding endpoints take no
 * Idempotency-Key and ignore one; the transport still sends a fresh key on writes, which changes nothing.
 * Nothing retries automatically except the transport's one refresh after a 401.
 */
export class ApiSetupService implements SetupService {
  private readonly deps: ApiSetupDependencies;

  constructor(deps: ApiSetupDependencies) {
    this.deps = deps;
  }

  readSetup(call: SetupCall): Promise<SetupResult<SetupStatus>> {
    return settle(() => this.deps.api.get(ROOT, { ...call, decode: decodeSetup }));
  }

  openParentLink(phone: string, call: SetupCall): Promise<SetupResult<ParentLink>> {
    // Not repeated automatically: a new link supersedes the previous one.
    return settle(() =>
      this.deps.api.post(`${ROOT}/parent-verifications`, { phone }, this.deps.api.newIdempotencyKey(), { ...call, decode: decodeParentLink }),
      "phone",
    );
  }

  readParentLink(call: SetupCall): Promise<SetupResult<ParentLinkStatus>> {
    return settle(() => this.deps.api.get(`${ROOT}/parent-verifications/current`, { ...call, decode: decodeParentLinkStatus }));
  }

  async withdrawParentLink(id: string, call: SetupCall): Promise<SetupResult<boolean>> {
    if (!UUID.test(id)) return { ok: false, error: "unavailable" };
    return settle(() =>
      this.deps.api.delete(`${ROOT}/parent-verifications/${apiPath(id)}`, this.deps.api.newIdempotencyKey(), {
        ...call,
        decode: (json) => boolean(read.object(json).withdrawn),
      }),
    );
  }

  sendParentCode(phone: string, call: SetupCall): Promise<SetupResult<ParentCodeChallenge>> {
    return settle(() =>
      this.deps.api.post(`${ROOT}/parent-codes`, { phone }, this.deps.api.newIdempotencyKey(), { ...call, decode: decodeCodeChallenge }),
      "phone",
    );
  }

  readParentCode(call: SetupCall): Promise<SetupResult<ParentCodeState>> {
    return settle(() => this.deps.api.get(`${ROOT}/parent-codes/current`, { ...call, decode: decodeCodeState }));
  }

  async verifyParentCode(id: string, code: string, call: SetupCall): Promise<SetupResult<null>> {
    if (!UUID.test(id)) return { ok: false, error: "unavailable" };
    return settle(() =>
      this.deps.api.post(`${ROOT}/parent-codes/${apiPath(id)}/verification`, { code }, this.deps.api.newIdempotencyKey(), {
        ...call,
        decode: (json) => {
          if (read.object(json).verified !== true) throw new TypeError("verified expected");
          return null;
        },
      }),
    );
  }

  async cancelParentCode(id: string, call: SetupCall): Promise<SetupResult<null>> {
    if (!UUID.test(id)) return { ok: false, error: "unavailable" };
    return settle(() =>
      this.deps.api.delete(`${ROOT}/parent-codes/${apiPath(id)}`, this.deps.api.newIdempotencyKey(), { ...call, decode: () => null }),
    );
  }

  chooseLevel(levelId: LevelId, call: SetupCall): Promise<SetupResult<null>> {
    return settle(() =>
      this.deps.api.put(`${ROOT}/level`, { level_id: levelId }, this.deps.api.newIdempotencyKey(), {
        ...call,
        decode: (json) => {
          if (read.object(json).level_id !== levelId) throw new TypeError("level expected");
          return null;
        },
      }),
    );
  }

  async accountPhone(call: SetupCall): Promise<string | null> {
    if (!this.deps.accessToken || !call.scope.isActive) return null;
    try {
      const token = await this.deps.accessToken();
      if (!call.scope.isActive) return null;
      const phone = jwtClaims(token)?.phone;
      return typeof phone === "string" && phone ? normalizeEgyptianPhone(phone.startsWith("+") ? phone : `+${phone}`) : null;
    } catch {
      return null;
    }
  }
}

async function settle<T>(run: () => Promise<T>, body?: "phone"): Promise<SetupResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return { ok: false, ...setupFailureOf(error, body) };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
