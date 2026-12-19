/**
 * Safe deep link intake. Links are parsed without the `URL` class (partial in React Native) and never
 * fetched: only recognised shapes become typed links, and secrets stay out of logs and navigation state.
 */

/** Academy student invite (`/invite/student/<token>`) or public booking link (`/invite/booking/<token>[/join]`). */
export type InvitationKind = "student" | "booking";

export type InvitationLink = Readonly<{ kind: InvitationKind; token: string }>;

export type AuthenticatedDeepLink =
  | Readonly<{ type: "notifications" }>
  | Readonly<{ type: "announcement"; academyId: string; announcementId: string }>
  | Readonly<{ type: "academic_note"; academyId: string; noteId: string }>;

export type DeepLink =
  | Readonly<{ type: "invitation"; invitation: InvitationLink }>
  | AuthenticatedDeepLink;

/**
 * - `unsupported`: not an Edra Student link (another scheme or host, an unknown path, the dev client's own
 *   launcher URLs). Ignore silently.
 * - `invalid`: an Edra invitation path with a malformed token. Offer another invitation.
 */
export type DeepLinkResult = { ok: true; link: DeepLink } | { ok: false; reason: "unsupported" | "invalid" };

export type DeepLinkOptions = Readonly<{
  /** The app's custom URL scheme (`edra-student`). */
  scheme: string;
  /** Exact HTTPS hosts whose invitation links are accepted (for pasted links and future verified app links). */
  trustedHosts?: readonly string[];
}>;

/** Same shape as the web's `isStudentInviteToken`: 32 random bytes, base64url without padding. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_URL_LENGTH = 2048;
const URL_PATTERN = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)(\/[^?#]*)?(?:\?[^#]*)?(?:#.*)?$/;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isInvitationToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function parseDeepLink(raw: unknown, options: DeepLinkOptions): DeepLinkResult {
  if (typeof raw !== "string" || raw.length > MAX_URL_LENGTH || /[\s\\]/.test(raw)) return unsupported();
  const match = URL_PATTERN.exec(raw);
  if (!match) return unsupported();
  const scheme = match[1]!.toLowerCase();
  const authority = match[2]!;
  const path = match[3] ?? "";

  let segments: string[];
  if (scheme === options.scheme.toLowerCase()) {
    // `edra-student://invite/student/<token>` puts `invite` in the host position; `edra-student:///invite/...` doesn't.
    segments = [authority, ...path.split("/")].filter(Boolean);
  } else if (scheme === "https") {
    if (authority.includes("@")) return unsupported();
    const host = authority.toLowerCase().replace(/:443$/, "");
    if (!options.trustedHosts?.some((trusted) => trusted.toLowerCase() === host)) return unsupported();
    segments = path.split("/").filter(Boolean);
  } else {
    return unsupported();
  }

  let decoded: string[];
  try {
    decoded = segments.map((segment) => decodeURIComponent(segment));
  } catch {
    return unsupported();
  }

  const [root, kind, token, suffix, ...rest] = decoded;
  if (root === "notifications" && kind === undefined) {
    return { ok: true, link: Object.freeze({ type: "notifications" }) };
  }
  if (root === "learn" && kind === "notifications" && token === undefined) {
    return { ok: true, link: Object.freeze({ type: "notifications" }) };
  }
  if (root === "announcements" && isUuid(kind) && isUuid(token) && suffix === undefined) {
    return {
      ok: true,
      link: Object.freeze({ type: "announcement", academyId: kind.toLowerCase(), announcementId: token.toLowerCase() }),
    };
  }
  if (root === "academic-notes" && isUuid(kind) && isUuid(token) && suffix === undefined) {
    return {
      ok: true,
      link: Object.freeze({ type: "academic_note", academyId: kind.toLowerCase(), noteId: token.toLowerCase() }),
    };
  }
  if (root !== "invite" || (kind !== "student" && kind !== "booking")) return unsupported();
  if (rest.length || (suffix !== undefined && !(kind === "booking" && suffix === "join"))) return unsupported();
  if (!isInvitationToken(token)) return { ok: false, reason: "invalid" };
  return { ok: true, link: Object.freeze({ type: "invitation", invitation: Object.freeze({ kind, token }) }) };
}

/** A display-safe stand-in for a secret token (diagnostics and the developer screens). */
export function redactToken(token: string): string {
  return `${token.slice(0, 4)}…(${token.length})`;
}

function unsupported(): DeepLinkResult {
  return { ok: false, reason: "unsupported" };
}

/**
 * The HTTPS hosts whose invitation links are trusted: only the configured student (learn) origin, which
 * is also the API origin. Port 443 is implied; another explicit port is kept so only that origin matches.
 * Returns none for anything but a plain `https://host[:port]` origin.
 */
export function trustedInvitationHosts(origin: string | null | undefined): string[] {
  const match = /^https:\/\/([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)(?::(\d{1,5}))?\/?$/.exec(origin?.trim() ?? "");
  if (!match) return [];
  const host = match[1]!.toLowerCase();
  const port = match[2];
  return [port && port !== "443" ? `${host}:${port}` : host];
}

/**
 * The public booking form for a first-time student (`form` result): built from the configured origin and the
 * validated token only, never from a scanned or pasted URL.
 */
export function bookingFormUrl(origin: string, invitation: InvitationLink): string | null {
  if (invitation.kind !== "booking" || !isInvitationToken(invitation.token) || trustedInvitationHosts(origin).length === 0) return null;
  return `${origin.trim().replace(/\/+$/, "")}/invite/booking/${invitation.token}`;
}
