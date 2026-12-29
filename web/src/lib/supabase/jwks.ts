import "@tanstack/react-start/server-only";
import type { JWK } from "@supabase/supabase-js";

import { publicEnv } from "@/lib/env/public";

type Jwks = { keys: JWK[] };

/** Matches @supabase/auth-js JWKS_TTL (10 minutes). */
const JWKS_TTL_MS = 10 * 60 * 1000;

let cachedUrl: string | null = null;
let cachedJwks: Jwks | null = null;
let cachedAt = 0;
let inFlight: Promise<Jwks | null> | null = null;

/**
 * Isolate-level JWKS cache shared across per-request Supabase clients.
 * `@supabase/auth-js` caches JWKS per `GoTrueClient` instance, so creating a fresh client per
 * request would otherwise hit `/.well-known/jwks.json` over HTTPS on every `getClaims()` call.
 * If a token's `kid` is not present (e.g. after key rotation), `GoTrueClient.fetchJwk` falls back
 * to fetching the fresh JWKS from Supabase automatically.
 */
export async function cachedSupabaseJwks(): Promise<Jwks | undefined> {
  const url = publicEnv.supabaseUrl;
  const key = publicEnv.supabasePublishableKey;
  if (!url || !key) return undefined;
  const now = Date.now();
  if (cachedJwks && cachedUrl === url && now - cachedAt < JWKS_TTL_MS) return cachedJwks;
  if (inFlight && cachedUrl === url) return (await inFlight) ?? undefined;
  cachedUrl = url;
  const endpoint = `${url.replace(/\/$/, "")}/auth/v1/.well-known/jwks.json`;
  inFlight = fetch(endpoint, { headers: { apikey: key } })
    .then(async (response) => {
      if (!response.ok) return null;
      const body = (await response.json()) as Partial<Jwks> | null;
      if (!body || !Array.isArray(body.keys) || body.keys.length === 0) return null;
      cachedJwks = { keys: body.keys };
      cachedAt = Date.now();
      return cachedJwks;
    })
    .catch(() => null)
    .finally(() => { inFlight = null; });
  return (await inFlight) ?? undefined;
}
