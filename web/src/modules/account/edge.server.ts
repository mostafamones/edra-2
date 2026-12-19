import "@tanstack/react-start/server-only";

import { publicEnv } from "@/lib/env/public";

/**
 * Forwards verified student bearer calls to the existing `account-contact` and `account-password`
 * Supabase Edge Functions using the caller's own access token, so all existing session-binding,
 * rate-limit, code-hashing and phone-guard rules apply unchanged.
 */
export type AccountEdgeResult =
  | { ok: true; status: number; body: Record<string, unknown> }
  | { ok: false; status: number; error: string; retryAt: string | null; message: string | null };

export async function callAccountEdge(
  name: "account-contact" | "account-password",
  token: string,
  body: Record<string, string>,
  fetcher: typeof fetch = fetch,
): Promise<AccountEdgeResult> {
  if (!publicEnv.supabaseUrl || !publicEnv.supabasePublishableKey) {
    return { ok: false, status: 503, error: "unavailable", retryAt: null, message: null };
  }
  try {
    const response = await fetcher(`${publicEnv.supabaseUrl}/functions/v1/${name}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: publicEnv.supabasePublishableKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (response.ok && json && typeof json === "object") {
      return { ok: true, status: response.status, body: json };
    }
    return {
      ok: false,
      status: response.status,
      error: typeof json?.error === "string" ? json.error : "unavailable",
      retryAt: typeof json?.retryAt === "string" ? json.retryAt : null,
      message: typeof json?.message === "string" ? json.message : null,
    };
  } catch {
    return { ok: false, status: 503, error: "unavailable", retryAt: null, message: null };
  }
}
