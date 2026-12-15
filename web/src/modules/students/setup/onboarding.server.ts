import "@tanstack/react-start/server-only";

import { publicEnv } from "@/lib/env/public";

/**
 * The trusted `student-onboarding` Supabase function owns parent codes (send, verify, invalidate) and
 * setup completion; the web portal calls it with the student's own access token. Native requests reach
 * the same function through this adapter with the caller's verified bearer token, so the function's
 * own checks (verified account phone, recovery-session refusal, limits, delivery) apply unchanged.
 */
export type OnboardingAction =
  | { action: "status" }
  | { action: "request"; phone: string }
  | { action: "invalidate"; challengeId: string }
  | { action: "verify"; challengeId: string; code: string }
  | { action: "complete"; levelId: string };

export type OnboardingResult = { ok: true; status: number; body: Record<string, unknown> } | { ok: false; status: number; error: string };

export async function callStudentOnboarding(token: string, body: OnboardingAction, fetcher: typeof fetch = fetch): Promise<OnboardingResult> {
  if (!publicEnv.supabaseUrl || !publicEnv.supabasePublishableKey) return { ok: false, status: 503, error: "unavailable" };
  try {
    const response = await fetcher(`${publicEnv.supabaseUrl}/functions/v1/student-onboarding`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, apikey: publicEnv.supabasePublishableKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await response.json().catch(() => null) as Record<string, unknown> | null;
    if (response.ok && json && typeof json === "object") return { ok: true, status: response.status, body: json };
    return { ok: false, status: response.status, error: typeof json?.error === "string" ? json.error : "unavailable" };
  } catch {
    return { ok: false, status: 503, error: "unavailable" };
  }
}
