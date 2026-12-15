import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withPublicApi } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson } from "@/lib/api/http";
import { phoneSchema } from "@/lib/phone";

import { completePasswordRecovery, verifyRecoveryCode } from "./recovery";
import { openRecoveryTicket, sealRecoveryTicket } from "./recovery-ticket";
import { newPasswordSchema } from "./validation";

/**
 * Native password recovery (`/api/v1/auth/recovery/*`), documented in
 * docs/api/student-onboarding.openapi.yaml. The app requests the code with Supabase Auth
 * (`signInWithOtp`, `shouldCreateUser: false`) exactly as the web page does; verification and the
 * password change run here with the same services as the cookie flow. The phone-code session never
 * reaches the app, grants no application access, and ends with a global sign-out.
 */

const METHODS = "POST, OPTIONS";
const verifyBody = z.object({ phone: phoneSchema, code: z.string().trim().regex(/^\d{6}$/) }).strict();
const passwordBody = z.object({ recovery_ticket: z.string().max(8192), password: z.string().max(200) }).strict();

/** POST /api/v1/auth/recovery/verification — exchanges the recovery code for an opaque ten-minute ticket. */
export const recoveryVerification = {
  POST: (request: Request) => withPublicApi(request, METHODS, async (context) => {
    const body = verifyBody.safeParse(await readJson(request, 4096));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    const result = await verifyRecoveryCode(body.data);
    if (!result.ok) {
      if (/rate limit|too many/i.test(result.message)) return apiError(context, "THROTTLED", { retryAfter: 60 });
      return apiError(context, "INVALID_CODE");
    }
    const sealed = await sealRecoveryTicket(result.tokens);
    if (!sealed) return apiError(context, "SERVICE_UNAVAILABLE");
    return apiJson(context, { recovery_ticket: sealed.ticket, expires_at: sealed.expiresAt });
  }),
  OPTIONS: (request: Request) => preflight(request, METHODS),
};

/**
 * POST /api/v1/auth/recovery/password — sets the new password and signs out every session, including
 * the recovery session itself. A rejected password keeps the ticket usable until it expires.
 */
export const recoveryPassword = {
  POST: (request: Request) => withPublicApi(request, METHODS, async (context) => {
    const body = passwordBody.safeParse(await readJson(request, 16384));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    if (!newPasswordSchema.max(72).safeParse(body.data.password).success) return apiError(context, "WEAK_PASSWORD");
    const tokens = await openRecoveryTicket(body.data.recovery_ticket);
    if (!tokens) return apiError(context, "RECOVERY_EXPIRED");
    const result = await completePasswordRecovery(body.data.password, tokens);
    if (result.ok) return apiJson(context, { password_changed: true, signed_out: true });
    if (result.stage === "signout") return apiError(context, "SIGN_OUT_INCOMPLETE", { details: { password_changed: true } });
    if (result.stage === "session") return apiError(context, "RECOVERY_EXPIRED");
    if (/weak|password|characters|different/i.test(result.message)) return apiError(context, "WEAK_PASSWORD", { message: "Choose a different, stronger password." });
    return apiError(context, "SERVICE_UNAVAILABLE");
  }),
  OPTIONS: (request: Request) => preflight(request, METHODS),
};
