import "@tanstack/react-start/server-only";

export type CloudflareAccessIdentity = {
  sub: string;
  email: string | null;
};

export type CloudflareAccessCheck =
  | { ok: true; enforced: boolean; identity: CloudflareAccessIdentity | null }
  | { ok: false; status: 403 | 503; reason: "misconfigured" | "missing_assertion" | "invalid_assertion" };

type JwkEntry = JsonWebKey & { kid?: string; alg?: string; kty?: string };
type CachedJwks = { teamOrigin: string; expiresAt: number; keys: Map<string, CryptoKey> };

let jwksCache: CachedJwks | null = null;
const JWKS_TTL_MS = 5 * 60 * 1000;

export function resetCloudflareAccessCache() {
  jwksCache = null;
}

function normalizeTeamOrigin(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function decodeBase64Url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function parseJsonPart(value: string): Record<string, unknown> | null {
  const bytes = decodeBase64Url(value);
  if (!bytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function fetchJwksKeys(teamOrigin: string, fetchImpl: typeof fetch): Promise<Map<string, CryptoKey>> {
  const response = await fetchImpl(`${teamOrigin}/cdn-cgi/access/certs`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`JWKS fetch failed (${response.status})`);
  const body = (await response.json()) as { keys?: unknown };
  if (!Array.isArray(body.keys)) throw new Error("Invalid JWKS payload");
  const keys = new Map<string, CryptoKey>();
  for (const entry of body.keys as JwkEntry[]) {
    if (!entry || typeof entry.kid !== "string" || entry.kty !== "RSA") continue;
    try {
      const cryptoKey = await crypto.subtle.importKey(
        "jwk",
        entry,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      );
      keys.set(entry.kid, cryptoKey);
    } catch {
      // Ignore malformed or unsupported key entries; valid keys remain usable.
    }
  }
  return keys;
}

async function getSigningKey(teamOrigin: string, kid: string, fetchImpl: typeof fetch): Promise<CryptoKey | null> {
  const now = Date.now();
  if (jwksCache && jwksCache.teamOrigin === teamOrigin && jwksCache.expiresAt > now) {
    const cached = jwksCache.keys.get(kid);
    if (cached) return cached;
  }
  const keys = await fetchJwksKeys(teamOrigin, fetchImpl);
  jwksCache = { teamOrigin, expiresAt: now + JWKS_TTL_MS, keys };
  return keys.get(kid) ?? null;
}

/**
 * Verifies the Cloudflare Access JWT (`Cf-Access-Jwt-Assertion`) for hosted admin traffic.
 * Production builds fail closed when Cloudflare Access configuration or assertion is missing.
 */
export async function verifyCloudflareAccessRequest(
  request: Request,
  options?: { env?: NodeJS.ProcessEnv; fetch?: typeof fetch; nowSeconds?: number },
): Promise<CloudflareAccessCheck> {
  const env = options?.env ?? process.env;
  const fetchImpl = options?.fetch ?? fetch;
  const teamOrigin = normalizeTeamOrigin(env.CF_ACCESS_TEAM_DOMAIN);
  const aud = env.CF_ACCESS_AUD?.trim() ?? "";
  const isProd = env.NODE_ENV === "production";
  const configured = Boolean(teamOrigin && aud);
  const required = isProd || env.EDRA_ADMIN_REQUIRE_CF_ACCESS === "true" || configured;

  if (!required) return { ok: true, enforced: false, identity: null };
  if (!teamOrigin || !aud) return { ok: false, status: 503, reason: "misconfigured" };

  const token = request.headers.get("cf-access-jwt-assertion")?.trim();
  if (!token) return { ok: false, status: 403, reason: "missing_assertion" };

  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, status: 403, reason: "invalid_assertion" };
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = parseJsonPart(headerPart);
  const payload = parseJsonPart(payloadPart);
  const signature = decodeBase64Url(signaturePart);
  if (!header || !payload || !signature || header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    return { ok: false, status: 403, reason: "invalid_assertion" };
  }

  const now = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || now >= payload.exp) return { ok: false, status: 403, reason: "invalid_assertion" };
  if (typeof payload.nbf === "number" && now < payload.nbf) return { ok: false, status: 403, reason: "invalid_assertion" };
  if (payload.iss !== teamOrigin) return { ok: false, status: 403, reason: "invalid_assertion" };

  const audiences = Array.isArray(payload.aud) ? payload.aud : typeof payload.aud === "string" ? [payload.aud] : [];
  if (!audiences.includes(aud)) return { ok: false, status: 403, reason: "invalid_assertion" };

  try {
    const key = await getSigningKey(teamOrigin, header.kid, fetchImpl);
    if (!key) return { ok: false, status: 403, reason: "invalid_assertion" };
    const signedData = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, new Uint8Array(signature), signedData);
    if (!valid) return { ok: false, status: 403, reason: "invalid_assertion" };
  } catch {
    return { ok: false, status: 403, reason: "invalid_assertion" };
  }

  const sub = typeof payload.sub === "string" && payload.sub.length > 0 ? payload.sub : "";
  const email = typeof payload.email === "string" && payload.email.length > 0 ? payload.email : null;
  if (!sub) return { ok: false, status: 403, reason: "invalid_assertion" };
  return { ok: true, enforced: true, identity: { sub, email } };
}
