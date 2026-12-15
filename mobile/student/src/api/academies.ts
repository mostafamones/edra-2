import type { AccountScope } from "../core/scope.ts";
import { ApiError, apiPath, type ApiClient } from "./client.ts";
import { read, UUID } from "./publicClient.ts";

/**
 * The connected academies of the signed-in student (`GET /api/v1/student/academies` and
 * `/academies/{academyId}`, web/docs/api/student-onboarding.md#handoff). They cover the post-join handoff
 * only: the selector list and one academy's access and current-year record. Home, ID, units and records need
 * their own contracts. Identity comes from the bearer session; the only client input is a listed academy id.
 */

export const ACADEMY_ACCESS = ["active", "suspended", "not_started", "no_current_year"] as const;
/** `not_started`: registered before teaching starts. `suspended`: archived participation or staff suspension. */
export type AcademyAccess = (typeof ACADEMY_ACCESS)[number];
export type ParticipationType = "in_person" | "online_only";

export type ConnectedAcademy = Readonly<{
  id: string;
  name: string;
  slug: string | null;
  access: AcademyAccess;
  participationType: ParticipationType | null;
}>;

export type AcademyRecord = Readonly<{
  fullName: string;
  levelName: string | null;
  trackName: string | null;
  groupName: string | null;
  participationType: ParticipationType;
}>;

export type AcademyDetail = Readonly<{
  academy: Readonly<{ id: string; name: string; slug: string | null; icon: string | null }>;
  startYear: number | null;
  access: AcademyAccess;
  record: AcademyRecord | null;
}>;

/**
 * - `not_connected`: 404 on the detail; the academy is no longer connected (reload the list).
 * - `unauthenticated`: 401 after the transport's one refresh; the session signs out.
 * - `student_required`: 403 for staff accounts. `phone_unverified`: 403 for an unverified login number.
 * - `rate_limited`, `unavailable`: refused or unreadable. `network`: no answer. `cancelled`: show nothing.
 */
export type AcademiesFailure =
  | "not_connected"
  | "unauthenticated"
  | "student_required"
  | "phone_unverified"
  | "rate_limited"
  | "unavailable"
  | "network"
  | "cancelled";

export type AcademiesResult<T> = Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: AcademiesFailure }>;

export type AcademiesCall = Readonly<{ scope: AccountScope; signal?: AbortSignal }>;

export interface AcademiesService {
  list(call: AcademiesCall): Promise<AcademiesResult<readonly ConnectedAcademy[]>>;
  detail(academyId: string, call: AcademiesCall): Promise<AcademiesResult<AcademyDetail>>;
}

const PARTICIPATION = ["in_person", "online_only"] as const;
const optionalString = (value: unknown): string | null => (value === null || value === undefined ? null : read.string(value));

function decodeConnected(value: unknown): ConnectedAcademy {
  const academy = read.object(value);
  return {
    id: read.string(academy.id, UUID),
    name: read.string(academy.name, /\S/),
    slug: optionalString(academy.slug),
    access: read.oneOf(academy.access, ACADEMY_ACCESS),
    participationType:
      academy.participation_type === null || academy.participation_type === undefined ? null : read.oneOf(academy.participation_type, PARTICIPATION),
  };
}

/** Validates the list. Duplicate ids are rejected so a selection is never ambiguous. */
export function decodeAcademies(json: unknown): readonly ConnectedAcademy[] {
  const items = read.object(json).academies;
  if (!Array.isArray(items)) throw new TypeError("array expected");
  const academies = items.map(decodeConnected);
  if (new Set(academies.map((academy) => academy.id)).size !== academies.length) throw new TypeError("duplicate academy");
  return academies;
}

/** Validates one academy. `expectedId` rejects an answer for another academy. */
export function decodeAcademyDetail(json: unknown, expectedId?: string): AcademyDetail {
  const body = read.object(json);
  const academy = read.object(body.academy);
  const id = read.string(academy.id, UUID);
  if (expectedId !== undefined && id !== expectedId) throw new TypeError("another academy");
  const startYear = body.start_year;
  if (startYear !== null && startYear !== undefined && (typeof startYear !== "number" || !Number.isInteger(startYear))) {
    throw new TypeError("year expected");
  }
  const record = body.record === null || body.record === undefined ? null : read.object(body.record);
  return {
    academy: { id, name: read.string(academy.name, /\S/), slug: optionalString(academy.slug), icon: optionalString(academy.icon) },
    startYear: typeof startYear === "number" ? startYear : null,
    access: read.oneOf(body.access, ACADEMY_ACCESS),
    record: record
      ? {
          fullName: read.string(record.full_name, /\S/),
          levelName: optionalString(record.level_name),
          trackName: optionalString(record.track_name),
          groupName: optionalString(record.group_name),
          participationType: read.oneOf(record.participation_type, PARTICIPATION),
        }
      : null,
  };
}

/** Maps a transport error by kind, status and stable code, never by message. */
export function academiesFailureOf(error: unknown): Readonly<{ ok: false; error: AcademiesFailure }> {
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
      if (failure?.status === 404) return { ok: false, error: "not_connected" };
      if (failure?.status === 429 || failure?.code === "THROTTLED") return { ok: false, error: "rate_limited" };
      return { ok: false, error: "unavailable" };
  }
}

export class ApiAcademiesService implements AcademiesService {
  private readonly api: ApiClient;

  constructor(api: ApiClient) {
    this.api = api;
  }

  async list(call: AcademiesCall): Promise<AcademiesResult<readonly ConnectedAcademy[]>> {
    try {
      return { ok: true, value: await this.api.get("api/v1/student/academies", { ...call, decode: decodeAcademies }) };
    } catch (error) {
      return academiesFailureOf(error);
    }
  }

  async detail(academyId: string, call: AcademiesCall): Promise<AcademiesResult<AcademyDetail>> {
    // Only a listed academy's id is ever requested; anything else is refused before the request.
    if (!UUID.test(academyId)) return { ok: false, error: "not_connected" };
    try {
      const value = await this.api.get(apiPath("api", "v1", "student", "academies", academyId), {
        ...call,
        decode: (json) => decodeAcademyDetail(json, academyId),
      });
      return { ok: true, value };
    } catch (error) {
      return academiesFailureOf(error);
    }
  }
}
