import type { InvitationLink } from "../links/deepLinks.ts";
import { read, type PublicApiClient } from "./publicClient.ts";

/**
 * Credential-free invitation preview (`POST /api/v1/student/invitations/preview`), signed in or out (docs/joining.md).
 * Public: it goes through `PublicApiClient`, never with the student's bearer token. It reveals only the
 * academy's name and artwork and the open year; the invitation stays pending through sign-in and setup.
 */
export type InvitationPreview = Readonly<{
  kind: "invite" | "booking";
  academy: Readonly<{ name: string; icon: string | null; bannerArtwork: string | null; bannerColor: string | null }>;
  /** `null` when the academy has no open year. */
  startYear: number | null;
}>;

/** `invalid`: malformed, foreign, revoked or replaced (offer another invitation). */
export type InvitationPreviewError = "invalid" | "rate_limited" | "unavailable" | "network" | "cancelled";

export type InvitationPreviewResult =
  | Readonly<{ ok: true; value: InvitationPreview }>
  | Readonly<{ ok: false; error: InvitationPreviewError; retryAfter?: number }>;

/** The API's reference form for a pending invitation (the app's `student` kind is the API's `invite`). */
export function invitationReference(link: InvitationLink): Readonly<{ kind: "invite" | "booking"; token: string }> {
  return { kind: link.kind === "student" ? "invite" : "booking", token: link.token };
}

export function decodeInvitationPreview(json: unknown): InvitationPreview {
  const body = read.object(json);
  const academy = read.object(body.academy);
  const optional = (value: unknown) => (value === null || value === undefined ? null : read.string(value));
  const color = optional(academy.banner_color);
  if (color !== null && !/^#[0-9a-f]{6}$/i.test(color)) throw new TypeError("color expected");
  let startYear: number | null = null;
  if (body.year !== null) {
    const year = read.object(body.year);
    if (typeof year.start_year !== "number" || !Number.isInteger(year.start_year)) throw new TypeError("year expected");
    startYear = year.start_year;
  }
  return {
    kind: read.oneOf(body.kind, ["invite", "booking"] as const),
    academy: {
      name: read.string(academy.name, /\S/),
      icon: optional(academy.icon),
      bannerArtwork: optional(academy.banner_artwork),
      bannerColor: color,
    },
    startYear,
  };
}

export async function previewInvitation(
  api: PublicApiClient,
  link: InvitationLink,
  signal?: AbortSignal,
): Promise<InvitationPreviewResult> {
  const result = await api.post("api/v1/student/invitations/preview", invitationReference(link), {
    decode: decodeInvitationPreview,
    signal,
    retry: "idempotent",
  });
  if (result.ok) return result;
  const { failure } = result;
  if (failure.kind === "cancelled") return { ok: false, error: "cancelled" };
  if (failure.kind !== "rejected") return { ok: false, error: failure.kind === "network" ? "network" : "unavailable" };
  if (failure.code === "INVITATION_INVALID") return { ok: false, error: "invalid" };
  if (failure.status === 429) return { ok: false, error: "rate_limited", ...(failure.retryAfter !== null ? { retryAfter: failure.retryAfter } : {}) };
  return { ok: false, error: "unavailable" };
}
