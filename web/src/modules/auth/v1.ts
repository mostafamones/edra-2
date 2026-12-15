import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withPublicApi } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, type ApiContext } from "@/lib/api/http";
import { phoneSchema } from "@/lib/phone";

import { completePasswordRecovery, discardRecoverySession, verifyRecoveryCode } from "./recovery";
import { createRecoveryStore, requesterAddress, type RecoveryStore } from "./recovery-store";
import { openRecoveryTicket, sealRecoveryTicket } from "./recovery-ticket";
import { newPasswordSchema } from "./validation";

/**
 * Native password recovery (`/api/v1/auth/recovery/*`), documented in
 * docs/api/student-onboarding.openapi.yaml. The app requests the code with Supabase Auth
 * (`signInWithOtp`, `shouldCreateUser: false`) exactly as the web page does; verification and the
 * password change run here with the same services as the cookie flow. The phone-code session never
 * reaches the app, grants no application access, and ends with a global sign-out.
 *
 * Code verification is limited per requester and per phone before Supabase is called. A ticket is
 * claimed exclusively before the password call: only a definite rejection that left the password
 * unchanged (weak or reused password, Auth throttling, Auth unreachable while restoring the session)
 * returns it. Every other outcome, including an unknown one or a failed sign-out, spends it.
 */

const METHODS = "POST, OPTIONS";
const verifyBody = z.object({ phone: phoneSchema, code: z.string().trim().regex(/^\d{6}$/) }).strict();
const passwordBody = z.object({ recovery_ticket: z.string().max(8192), password: z.string().max(200) }).strict();

type Deps = { store: () => RecoveryStore | null };
const defaults: Deps = { store: () => createRecoveryStore() };

const throttled = (context: ApiContext, retryAfter: number) => apiError(context, "THROTTLED", { retryAfter });
const AUTH_RETRY_SECONDS = 60;

/** POST /api/v1/auth/recovery/verification — exchanges the recovery code for an opaque ten-minute ticket. */
export function recoveryVerificationHandlers(deps: Deps = defaults) {
  return {
    POST: (request: Request) => withPublicApi(request, METHODS, async (context) => {
      const body = verifyBody.safeParse(await readJson(request, 4096));
      if (!body.success) return apiError(context, "INVALID_REQUEST");
      const store = deps.store();
      if (!store) return apiError(context, "SERVICE_UNAVAILABLE");
      const attempt = await store.beginVerification(requesterAddress(request), body.data.phone);
      if (!attempt) return apiError(context, "SERVICE_UNAVAILABLE");
      if (!attempt.allowed) return throttled(context, attempt.retryAfter);

      const result = await verifyRecoveryCode(body.data);
      if (!result.ok) {
        if (result.failure === "throttled") return throttled(context, AUTH_RETRY_SECONDS);
        if (result.failure === "unavailable") return apiError(context, "SERVICE_UNAVAILABLE");
        return apiError(context, "INVALID_CODE");
      }
      const sealed = await sealRecoveryTicket(result.tokens);
      if (!sealed || !(await store.issue(sealed.id, result.userId, sealed.expiresAt))) {
        await discardRecoverySession(result.tokens);
        return apiError(context, "SERVICE_UNAVAILABLE");
      }
      return apiJson(context, { recovery_ticket: sealed.ticket, expires_at: sealed.expiresAt });
    }),
    OPTIONS: (request: Request) => preflight(request, METHODS),
  };
}

/**
 * POST /api/v1/auth/recovery/password — sets the new password and signs out every session, including
 * the recovery session itself. A rejected password keeps the ticket usable until it expires.
 */
export function recoveryPasswordHandlers(deps: Deps = defaults) {
  return {
    POST: (request: Request) => withPublicApi(request, METHODS, async (context) => {
      const body = passwordBody.safeParse(await readJson(request, 16384));
      if (!body.success) return apiError(context, "INVALID_REQUEST");
      // Expiry and authenticity first, so a dead ticket never invites another password attempt.
      const opened = await openRecoveryTicket(body.data.recovery_ticket);
      if (!opened) return apiError(context, "RECOVERY_EXPIRED");
      if (!newPasswordSchema.max(72).safeParse(body.data.password).success) return apiError(context, "WEAK_PASSWORD");
      const store = deps.store();
      if (!store) return apiError(context, "SERVICE_UNAVAILABLE");

      const claimId = crypto.randomUUID();
      const claim = await store.claim(opened.id, claimId);
      if (claim === "error") return apiError(context, "SERVICE_UNAVAILABLE");
      if (claim === "unavailable") return apiError(context, "RECOVERY_EXPIRED");
      // From here an exception leaves the claim held: the ticket is spent, never reusable.
      const release = async (response: Response) =>
        (await store.release(opened.id, claimId)) ? response : apiError(context, "RECOVERY_EXPIRED");
      const spend = async (response: Response) => {
        await store.spend(opened.id, claimId);
        return response;
      };

      const result = await completePasswordRecovery(body.data.password, opened.tokens);
      if (result.ok) return spend(apiJson(context, { password_changed: true, signed_out: true }));
      if (result.stage === "signout") return spend(apiError(context, "SIGN_OUT_INCOMPLETE", { details: { password_changed: true } }));
      if (result.failure === "throttled") return release(throttled(context, AUTH_RETRY_SECONDS));
      if (result.stage === "session") {
        if (result.failure === "unavailable") return release(apiError(context, "SERVICE_UNAVAILABLE"));
        return spend(apiError(context, "RECOVERY_EXPIRED"));
      }
      if (result.failure === "weak_password") return release(apiError(context, "WEAK_PASSWORD"));
      if (result.failure === "same_password") return release(apiError(context, "WEAK_PASSWORD", { message: "Choose a password different from your current one." }));
      if (result.failure === "session" || result.failure === "invalid_code") return spend(apiError(context, "RECOVERY_EXPIRED"));
      // Unknown outcome: the password may have changed. The ticket stays spent.
      return spend(apiError(context, "SERVICE_UNAVAILABLE"));
    }),
    OPTIONS: (request: Request) => preflight(request, METHODS),
  };
}

export const recoveryVerification = recoveryVerificationHandlers();
export const recoveryPassword = recoveryPasswordHandlers();
