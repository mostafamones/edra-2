import type { AccountScope } from "../core/scope.ts";
import type { InvitationLink } from "../links/deepLinks.ts";
import { ApiError, type ApiClient } from "./client.ts";
import { invitationReference } from "./invitationPreview.ts";
import { read, UUID } from "./publicClient.ts";

/**
 * Invitation resolution and explicit confirmation for the signed-in student
 * (`/api/v1/student/invitations/{resolution,completion}`, web/docs/api/student-onboarding.md#joining-an-academy).
 * The backend decides every path; the app routes by `result` and never links on its own. Identity comes
 * from the bearer session: requests carry only the invitation reference, the opaque `confirmation` from the
 * reviewed resolution and, for enrollment, the chosen track and group. Implementations never reject.
 */

export const JOIN_RESULTS = [
  "existing",
  "enroll",
  "connected",
  "staff_help",
  "level_unavailable",
  "closed",
  "unavailable",
  "form",
  "group_full",
  "invalid_choice",
  "changed",
  "invalid",
  "unverified",
  "setup_required",
] as const;
export type JoinResult = (typeof JOIN_RESULTS)[number];

export type JoinAcademy = Readonly<{ id: string; name: string; icon: string | null }>;

/** The academy record shown for explicit connection (`existing` only). */
export type JoinRecord = Readonly<{
  fullName: string;
  levelName: string | null;
  trackName: string | null;
  groupName: string | null;
  /** The academy-issued code while the academy uses codes; never invented. */
  studentCode: string | null;
}>;

export type JoinSlot = Readonly<{ weekday: number; startsAt: string; location: string | null }>;
export type JoinGroup = Readonly<{ id: string; name: string; full: boolean; seatsLeft: number | null; slots: readonly JoinSlot[] }>;
export type JoinProgram = Readonly<{
  levelId: string;
  levelName: string;
  trackId: string | null;
  trackName: string | null;
  groups: readonly JoinGroup[];
}>;

/** Opaque, `^[0-9a-f]{64}$`. Sent back unchanged; never built, stored across accounts or reused. */
export type Confirmation = string & { readonly __confirmation: unique symbol };

export type StaffHelpReason = "archived" | "conflict" | "details";

export type JoinState =
  | Readonly<{ result: "existing"; academy: JoinAcademy; student: JoinRecord; confirmation: Confirmation }>
  | Readonly<{
      result: "enroll";
      academy: JoinAcademy;
      confirmation: Confirmation;
      returning: boolean;
      programs: readonly JoinProgram[];
      groupOptional: boolean;
    }>
  | Readonly<{ result: "connected"; academy: JoinAcademy }>
  | ExitState
  | Readonly<{ result: "group_full" | "invalid_choice" | "changed" | "unverified" | "setup_required"; academy: JoinAcademy | null }>;

/** Safe exits: nothing was created and there is no way around them in the app. */
export type ExitState =
  | Readonly<{ result: "staff_help"; academy: JoinAcademy | null; reason: StaffHelpReason | null }>
  | Readonly<{ result: "level_unavailable" | "closed" | "unavailable" | "form" | "invalid"; academy: JoinAcademy | null }>;

export type JoinIntent =
  | Readonly<{ intent: "connect"; confirmation: Confirmation }>
  | Readonly<{ intent: "enroll"; confirmation: Confirmation; trackId: string | null; groupId: string | null }>;

/**
 * - `entry_changed`: 409 `ENTRY_CHANGED`; nothing was saved and `state` is the fresh resolution to review.
 * - `unauthenticated`: 401 after the transport's one refresh; the session signs out.
 * - `student_required` / `phone_unverified`: 403 for staff accounts or an unverified login number.
 * - `invalid`: 400 for a reference the server can't read (treat like an invalid invitation).
 * - `rate_limited`: 429. `unavailable`: any other refusal or an unreadable answer.
 * - `network`: no answer was read; for a completion the outcome is unknown, so repeat the same request.
 * - `cancelled`: the account scope or the caller ended the request; show nothing.
 */
export type JoinFailure =
  | "entry_changed"
  | "unauthenticated"
  | "student_required"
  | "phone_unverified"
  | "invalid"
  | "rate_limited"
  | "unavailable"
  | "network"
  | "cancelled";

export type JoinOutcome =
  | Readonly<{ ok: true; value: JoinState }>
  | Readonly<{ ok: false; error: Exclude<JoinFailure, "entry_changed">; retryAfter?: number }>
  | Readonly<{ ok: false; error: "entry_changed"; state: JoinState }>;

export type JoinCall = Readonly<{ scope: AccountScope; signal?: AbortSignal }>;

export interface JoinService {
  /** Read only and repeatable. Never links. */
  resolve(invitation: InvitationLink, call: JoinCall): Promise<JoinOutcome>;
  /** Safe to repeat with the same payload; only `result: connected` is success. */
  complete(invitation: InvitationLink, intent: JoinIntent, call: JoinCall): Promise<JoinOutcome>;
}

const CONFIRMATION = /^[0-9a-f]{64}$/;
const TIME = /^[0-9]{2}:[0-9]{2}$/;
const REASONS = ["archived", "conflict", "details"] as const;

const optionalString = (value: unknown): string | null => (value === null || value === undefined ? null : read.string(value));
const boolean = (value: unknown): boolean => {
  if (typeof value !== "boolean") throw new TypeError("boolean expected");
  return value;
};
const array = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new TypeError("array expected");
  return value;
};

function decodeAcademy(value: unknown): JoinAcademy {
  const academy = read.object(value);
  return { id: read.string(academy.id, UUID), name: read.string(academy.name, /\S/), icon: optionalString(academy.icon) };
}

function decodeRecord(value: unknown): JoinRecord {
  const student = read.object(value);
  return {
    fullName: read.string(student.full_name, /\S/),
    levelName: optionalString(student.level_name),
    trackName: optionalString(student.track_name),
    groupName: optionalString(student.group_name),
    studentCode: optionalString(student.student_code),
  };
}

function decodeProgram(value: unknown): JoinProgram {
  const program = read.object(value);
  const trackId = optionalString(program.track_id);
  if (trackId !== null && !UUID.test(trackId)) throw new TypeError("uuid expected");
  return {
    levelId: read.string(program.level_id),
    levelName: read.string(program.level_name),
    trackId,
    trackName: optionalString(program.track_name),
    groups: array(program.groups).map((item) => {
      const group = read.object(item);
      const seats = group.seats_left;
      if (seats !== null && seats !== undefined && (typeof seats !== "number" || !Number.isInteger(seats) || seats < 0)) {
        throw new TypeError("seats expected");
      }
      return {
        id: read.string(group.id, UUID),
        name: read.string(group.name),
        full: boolean(group.full),
        seatsLeft: typeof seats === "number" ? seats : null,
        slots: array(group.slots).map((entry) => {
          const slot = read.object(entry);
          const weekday = slot.weekday;
          if (typeof weekday !== "number" || !Number.isInteger(weekday) || weekday < 0 || weekday > 6) throw new TypeError("weekday expected");
          return { weekday, startsAt: read.string(slot.starts_at, TIME), location: optionalString(slot.location) };
        }),
      };
    }),
  };
}

/** Validates a `JoinState`. Fields that belong to other results are ignored, so nothing leaks across states. */
export function decodeJoinState(json: unknown): JoinState {
  const body = read.object(json);
  const result = read.oneOf(body.result, JOIN_RESULTS);
  const academy = body.academy === null || body.academy === undefined ? null : decodeAcademy(body.academy);
  const confirmation = () => read.string(body.confirmation, CONFIRMATION) as Confirmation;
  const required = () => {
    if (!academy) throw new TypeError("academy expected");
    return academy;
  };
  switch (result) {
    case "existing":
      return { result, academy: required(), student: decodeRecord(body.student), confirmation: confirmation() };
    case "enroll":
      return {
        result,
        academy: required(),
        confirmation: confirmation(),
        returning: boolean(body.returning),
        programs: array(body.programs).map(decodeProgram),
        groupOptional: boolean(body.group_optional),
      };
    case "connected":
      return { result, academy: required() };
    case "staff_help":
      return { result, academy, reason: body.reason === undefined || body.reason === null ? null : read.oneOf(body.reason, REASONS) };
    default:
      return { result, academy };
  }
}

/** Maps a transport error by status and stable code, never by message. */
export function joinFailureOf(error: unknown, operation: "resolve" | "complete"): Exclude<JoinOutcome, { ok: true }> {
  if (!(error instanceof ApiError)) return { ok: false, error: "network" };
  const failure = error.failure;
  switch (error.kind) {
    case "cancelled":
      return { ok: false, error: "cancelled" };
    case "network":
      return { ok: false, error: "network" };
    case "unauthenticated":
      return { ok: false, error: "unauthenticated" };
    case "unreadable":
      return { ok: false, error: "unavailable" };
    case "forbidden":
      if (failure?.code === "ACCOUNT_PHONE_UNVERIFIED") return { ok: false, error: "phone_unverified" };
      return { ok: false, error: failure?.code === "STUDENT_ACCOUNT_REQUIRED" ? "student_required" : "unavailable" };
    case "rejected":
      break;
  }
  if (!failure) return { ok: false, error: "unavailable" };
  if (failure.code === "ENTRY_CHANGED") {
    const details = failure.details;
    try {
      return { ok: false, error: "entry_changed", state: decodeJoinState(read.object(details).state) };
    } catch {
      return { ok: false, error: "unavailable" };
    }
  }
  if (failure.code === "THROTTLED" || failure.status === 429) {
    return { ok: false, error: "rate_limited", ...(failure.retryAfter !== null ? { retryAfter: failure.retryAfter } : {}) };
  }
  if (failure.code === "INVITATION_INVALID" || (operation === "resolve" && failure.status === 400 && failure.code === "INVALID_REQUEST")) return { ok: false, error: "invalid" };
  return { ok: false, error: "unavailable" };
}

/** The completion body: the reference plus the reviewed intent (no record, user or level ids). */
export function completionBody(invitation: InvitationLink, intent: JoinIntent): Record<string, unknown> {
  const reference = invitationReference(invitation);
  if (intent.intent === "connect") return { ...reference, intent: "connect", confirmation: intent.confirmation };
  return { ...reference, intent: "enroll", confirmation: intent.confirmation, track_id: intent.trackId, group_id: intent.groupId };
}

export class ApiJoinService implements JoinService {
  private readonly api: ApiClient;

  constructor(api: ApiClient) {
    this.api = api;
  }

  async resolve(invitation: InvitationLink, call: JoinCall): Promise<JoinOutcome> {
    try {
      const value = await this.api.post("api/v1/student/invitations/resolution", invitationReference(invitation), null, {
        ...call,
        decode: decodeJoinState,
      });
      return { ok: true, value };
    } catch (error) {
      return joinFailureOf(error, "resolve");
    }
  }

  async complete(invitation: InvitationLink, intent: JoinIntent, call: JoinCall): Promise<JoinOutcome> {
    if (!CONFIRMATION.test(intent.confirmation)) return { ok: false, error: "unavailable" };
    if (intent.intent === "enroll" && [intent.trackId, intent.groupId].some((id) => id !== null && !UUID.test(id))) {
      return { ok: false, error: "unavailable" };
    }
    try {
      // The contract takes no Idempotency-Key: a repeated completion answers `connected` without a second record.
      const value = await this.api.post("api/v1/student/invitations/completion", completionBody(invitation, intent), null, {
        ...call,
        decode: decodeJoinState,
      });
      return { ok: true, value };
    } catch (error) {
      return joinFailureOf(error, "complete");
    }
  }
}
