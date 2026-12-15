import type { AccountScope } from "../core/scope.ts";
import { ACADEMY_ACCESS, type AcademyAccess, type ParticipationType } from "./academies.ts";
import { ApiError, type ApiClient } from "./client.ts";
import { read, UUID } from "./publicClient.ts";

/**
 * The signed-in student's academy IDs (`GET /api/v1/student/ids`, web/docs/api/student-home.md#student-id):
 * one per connected academy with a current-year record, in academy-name order, including suspended and
 * not-yet-started participation. Identity comes from the bearer session; the request carries no input.
 *
 * Online only: the IDs live in memory while the ID screen is open. Never persist, log or report a student
 * code or QR payload.
 */

/** The instructor scanner's accepted code shape (trimmed, uppercased). */
export const STUDENT_CODE = /^[A-Z0-9-]{1,20}$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const PARTICIPATION = ["in_person", "online_only"] as const;
/** An academy without a current-year record has no ID, so `no_current_year` never belongs here. */
const ID_ACCESS = ACADEMY_ACCESS.filter((access) => access !== "no_current_year");

export type StudentId = Readonly<{
  academy: Readonly<{
    id: string;
    name: string;
    slug: string;
    icon: string;
    /** Artwork catalog id; null or unknown uses the built-in fallback. */
    bannerArtwork: string | null;
    bannerColor: string | null;
  }>;
  startYear: number | null;
  access: Exclude<AcademyAccess, "no_current_year">;
  /** The card face: the academy record name and, beneath it only, the school level. */
  record: Readonly<{ fullName: string; levelName: string | null }>;
  /** Academy details only, never on the card face. */
  details: Readonly<{ trackName: string | null; groupName: string | null; participationType: ParticipationType }>;
  /** The academy-issued code exactly as the instructor scanner accepts it, or `null`: no code and no QR. */
  studentCode: string | null;
  /** The bare QR text; equals `studentCode`. */
  qrPayload: string | null;
}>;

/**
 * - `unauthenticated`: 401 after the transport's one refresh; the session signs out.
 * - `student_required`: 403 for staff accounts.
 * - `rate_limited`, `unavailable`: refused or unreadable (including a response that fails strict decoding).
 * - `network`: no answer. `cancelled`: show nothing.
 */
export type StudentIdsFailure = "unauthenticated" | "student_required" | "rate_limited" | "unavailable" | "network" | "cancelled";

export type StudentIdsResult = Readonly<{ ok: true; value: readonly StudentId[] }> | Readonly<{ ok: false; error: StudentIdsFailure }>;

export type StudentIdsCall = Readonly<{ scope: AccountScope; signal?: AbortSignal }>;

export interface StudentIdsService {
  list(call: StudentIdsCall): Promise<StudentIdsResult>;
}

function nullable<T>(value: unknown, decode: (value: unknown) => T): T | null {
  if (value === null) return null;
  return decode(value);
}

function required(body: Record<string, unknown>, key: string): unknown {
  if (!(key in body)) throw new TypeError(`${key} expected`);
  return body[key];
}

function decodeStudentId(value: unknown): StudentId {
  const body = read.object(value);
  const academy = read.object(required(body, "academy"));
  const record = read.object(required(body, "record"));
  const details = read.object(required(body, "details"));
  const startYear = required(body, "start_year");
  if (startYear !== null && (typeof startYear !== "number" || !Number.isInteger(startYear))) {
    throw new TypeError("year expected");
  }
  const studentCode = nullable(required(body, "student_code"), (code) => read.string(code, STUDENT_CODE));
  const qrPayload = nullable(required(body, "qr_payload"), (payload) => read.string(payload));
  // The QR must carry exactly the readable code: a mismatch, or one without the other, is refused.
  if (qrPayload !== studentCode) throw new TypeError("payload mismatch");
  return {
    academy: {
      id: read.string(required(academy, "id"), UUID),
      name: read.string(required(academy, "name"), /\S/),
      slug: read.string(required(academy, "slug")),
      icon: read.string(required(academy, "icon")),
      bannerArtwork: nullable(required(academy, "banner_artwork"), (artwork) => read.string(artwork)),
      bannerColor: nullable(required(academy, "banner_color"), (color) => read.string(color, HEX_COLOR)),
    },
    startYear: startYear as number | null,
    access: read.oneOf(required(body, "access"), ID_ACCESS),
    record: {
      fullName: read.string(required(record, "full_name"), /\S/),
      levelName: nullable(required(record, "level_name"), (level) => read.string(level, /\S/)),
    },
    details: {
      trackName: nullable(required(details, "track_name"), (track) => read.string(track)),
      groupName: nullable(required(details, "group_name"), (group) => read.string(group)),
      participationType: read.oneOf(required(details, "participation_type"), PARTICIPATION),
    },
    studentCode,
    qrPayload,
  };
}

/** Validates the whole response; any invalid entry or a repeated academy rejects it. */
export function decodeStudentIds(json: unknown): readonly StudentId[] {
  const items = read.object(json).ids;
  if (!Array.isArray(items)) throw new TypeError("array expected");
  const ids = items.map(decodeStudentId);
  if (new Set(ids.map((id) => id.academy.id)).size !== ids.length) throw new TypeError("duplicate academy");
  return ids;
}

/** Maps a transport error by kind, status and stable code, never by message. */
export function studentIdsFailureOf(error: unknown): Readonly<{ ok: false; error: StudentIdsFailure }> {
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
      return { ok: false, error: failure?.code === "STUDENT_ACCOUNT_REQUIRED" ? "student_required" : "unavailable" };
    case "rejected":
      if (failure?.status === 429 || failure?.code === "THROTTLED") return { ok: false, error: "rate_limited" };
      return { ok: false, error: "unavailable" };
  }
}

export class ApiStudentIdsService implements StudentIdsService {
  private readonly api: ApiClient;

  constructor(api: ApiClient) {
    this.api = api;
  }

  async list(call: StudentIdsCall): Promise<StudentIdsResult> {
    try {
      return { ok: true, value: await this.api.get("api/v1/student/ids", { ...call, decode: decodeStudentIds }) };
    } catch (error) {
      return studentIdsFailureOf(error);
    }
  }
}
