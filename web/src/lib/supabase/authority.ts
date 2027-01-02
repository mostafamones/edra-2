import { publicEnv } from "@/lib/env/public";
import "@tanstack/react-start/server-only";

import { createClient as createTokenClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "./database.types";
import { tryRequestCache } from "@/lib/server/try-request-cache";
import { cachedSupabaseJwks } from "./jwks";
import { createClient } from "./server";
import { isPhoneCodeSession } from "./session-grade";

export type Db = SupabaseClient<Database>;

/**
 * A verified signed-in caller and the database client that acts as them, so RLS stays active.
 * Web requests use the cookie session; external API requests use a staff access token. Phone-code
 * (recovery) sessions are refused here; the database also refuses them and any revoked session.
 */
export type Authority = { db: Db; userId: string };

/** The signed-in user from the request's auth cookies, or null. Memoized per request. */
export const cookieAuthority = tryRequestCache(async function cookieAuthority(): Promise<Authority | null> {
  const [db, jwks] = await Promise.all([createClient(), cachedSupabaseJwks()]);
  const { data } = await db.auth.getClaims(undefined, jwks ? { jwks } : undefined);
  const userId = data?.claims?.sub;
  if (!userId || isPhoneCodeSession(data.claims)) return null;
  return { db: db as unknown as Db, userId };
});

/**
 * The user a Supabase access token belongs to, or null when it is invalid or expired. The token is
 * verified (signature and expiry) and then sent with every query so RLS sees that user. Never
 * accepts the project publishable key as authentication.
 */
export async function bearerAuthority(token: string): Promise<Authority | null> {
  const db = createTokenClient<Database>(publicEnv.supabaseUrl!, publicEnv.supabasePublishableKey!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  try {
    const jwks = await cachedSupabaseJwks();
    const { data, error } = await db.auth.getClaims(token, jwks ? { jwks } : undefined);
    const claims = data?.claims;
    if (error || !claims?.sub || claims.role !== "authenticated" || isPhoneCodeSession(claims)) return null;
    return { db, userId: claims.sub };
  } catch {
    return null;
  }
}
