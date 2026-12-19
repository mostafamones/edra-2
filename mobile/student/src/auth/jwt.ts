/**
 * Reads (never verifies) a Supabase access token's claims on the device. The auth server and the database
 * remain the authority; these reads only keep the client from treating a session the server rejects as an
 * ordinary student session.
 */

/** The decoded payload, or `null` when the token isn't a readable JWT. */
export function jwtClaims(token: string): Record<string, unknown> | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const value: unknown = JSON.parse(decodeBase64Url(payload));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Authentication methods that only verify a phone (sign-up codes, password recovery, magic links). The
 * database refuses these sessions for every application request (`edra_auth.session_allowed`), so the app
 * never treats them as a signed-in student either.
 */
const RESTRICTED_METHODS = new Set(["otp", "recovery", "magiclink"]);

/**
 * True only for a session the server accepts as ordinary student access: a readable token whose `amr`
 * contains no phone-code or recovery method. Unreadable tokens are not ordinary.
 */
export function isOrdinarySession(accessToken: string): boolean {
  const claims = jwtClaims(accessToken);
  if (!claims) return false;
  const amr = claims.amr;
  if (!Array.isArray(amr)) return true; // No recorded methods: nothing restricted to reject.
  return !amr.some((entry) => {
    const method = typeof entry === "object" && entry !== null ? (entry as { method?: unknown }).method : entry;
    return typeof method === "string" && RESTRICTED_METHODS.has(method);
  });
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** base64url to a UTF-8 string without `atob`, `Buffer` or `TextDecoder`, so Hermes and Node agree. */
function decodeBase64Url(input: string): string {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of input.replace(/=+$/, "")) {
    const value = ALPHABET.indexOf(char === "+" ? "-" : char === "/" ? "_" : char);
    if (value < 0) throw new Error("Invalid base64url");
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return decodeURIComponent(bytes.map((byte) => `%${byte.toString(16).padStart(2, "0")}`).join(""));
}
