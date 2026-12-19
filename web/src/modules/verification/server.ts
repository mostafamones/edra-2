import "@tanstack/react-start/server-only";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { publicEnv } from "@/lib/env/public";
import { inboundTexts, whatsappInboundConfig, type InboundConfig } from "@/lib/messaging/whatsapp";
import { normalizeEgyptianPhone } from "@/lib/phone";
import { getRequest } from "@/lib/server/request";
import { cookieAuthority } from "@/lib/supabase/authority";
import type { Database } from "@/lib/supabase/database.types";
import { newPasswordSchema } from "@/modules/auth/validation";

import { challengeLink, hashSecret, newChallengeToken, newClaimSecret, parseChallengeToken } from "./challenge";
import type { ParentChallenge, ParentStatus, SignupChallenge, SignupCompletion, SignupStatus, VerificationResult } from "./types";

/**
 * Inbound WhatsApp verification. Starting a challenge and reading its status run here with the
 * service role after the caller's checks; the database owns limits, binding and atomic consumption.
 * Nothing is logged: messages carry phone numbers.
 */
type ServiceDb = ReturnType<typeof createClient<Database>>;
function serviceDb(): ServiceDb | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return key ? createClient<Database>(publicEnv.supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

const started = z.object({ status: z.literal("started"), id: z.guid(), phone: z.string(), expiresAt: z.string(), retryAt: z.string() });
const refused = z.object({ status: z.string(), retryAt: z.string().optional() });

export type SignupMode = "inbound" | "code" | "unavailable";

/**
 * How signup proves the phone. `WHATSAPP_SIGNUP_VERIFICATION=code` keeps the legacy outbound code
 * (Supabase signUp and the Send SMS Hook); `inbound` requires inbound verification. Unset means inbound
 * when the verification number is configured, otherwise the legacy code.
 */
export function signupMode(env: Record<string, string | undefined> = process.env, inbound: InboundConfig | null = whatsappInboundConfig(env)): SignupMode {
  const requested = env.WHATSAPP_SIGNUP_VERIFICATION?.trim().toLowerCase();
  if (requested === "code") return "code";
  if (requested === "inbound") return inbound ? "inbound" : "unavailable";
  return inbound ? "inbound" : "code";
}

/** Hash of the client address for anonymous signup limits; the raw address is never stored. */
function requesterHash(): string {
  let address = "unknown";
  try {
    const headers = getRequest().headers;
    address = headers.get("cf-connecting-ip")?.trim() || headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  } catch {
    // No request context (tests): one shared bucket.
  }
  return hashSecret(`requester:${address.slice(0, 100)}`);
}

const signupInput = z.object({ phone: z.string(), fullName: z.string().trim().min(1).max(120) });

/**
 * Inbound-first signup, step one. No Auth account is created and nothing is sent: the browser receives
 * a wa.me link carrying a fresh challenge and a claim secret bound to this attempt only. The phone's
 * existing accounts are not consulted, so the answer reveals nothing about them.
 */
export async function startSignupVerification(input: unknown, deps: { db: ServiceDb | null; mode: SignupMode; inbound: InboundConfig | null; requester: () => string } = { db: serviceDb(), mode: signupMode(), inbound: whatsappInboundConfig(), requester: requesterHash }): Promise<VerificationResult<SignupChallenge>> {
  if (deps.mode === "code") return fail("use_code");
  const parsed = signupInput.safeParse(input);
  const phone = parsed.success ? normalizeEgyptianPhone(parsed.data.phone) : null;
  if (!parsed.success || !phone) return fail("invalid_request");
  if (deps.mode !== "inbound" || !deps.db || !deps.inbound) return fail("unavailable");
  const token = newChallengeToken("account_signup");
  const claim = newClaimSecret();
  const { data, error } = await deps.db.rpc("start_signup_whatsapp_verification", {
    p_phone: phone, p_full_name: parsed.data.fullName, p_token_hash: hashSecret(token), p_claim_hash: hashSecret(claim), p_requester_hash: deps.requester(),
  });
  if (error) return fail("unavailable");
  const result = started.safeParse(data);
  if (!result.success) {
    const status = refused.safeParse(data).data?.status;
    return fail(status === "cooldown" || status === "rate_limited" ? status : "unavailable");
  }
  const { id, expiresAt, retryAt } = result.data;
  return { ok: true, data: { id, claim, phone, link: challengeLink(deps.inbound.number, "account_signup", token), expiresAt, retryAt } };
}

const claimInput = z.object({ id: z.guid(), claim: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const signupStatus = z.object({ status: z.enum(["pending", "verified", "expired", "locked", "superseded", "completed", "not_found"]) });

/** Only the browser that started the challenge holds its claim secret. Verification alone yields no account or session. */
export async function readSignupVerification(input: unknown, db: ServiceDb | null = serviceDb()): Promise<VerificationResult<SignupStatus>> {
  const parsed = claimInput.safeParse(input);
  if (!parsed.success) return fail("invalid_request");
  if (!db) return fail("unavailable");
  const { data, error } = await db.rpc("signup_whatsapp_verification_status", { p_id: parsed.data.id, p_claim_hash: hashSecret(parsed.data.claim) });
  const result = signupStatus.safeParse(data);
  return error || !result.success ? fail("unavailable") : { ok: true, data: result.data.status };
}

const completeInput = claimInput.extend({ password: newPasswordSchema.max(72) });
const claimed = z.discriminatedUnion("status", [
  z.object({ status: z.literal("create"), phone: z.string(), fullName: z.string() }),
  z.object({ status: z.literal("replace"), userId: z.guid(), phone: z.string(), fullName: z.string() }),
  z.object({ status: z.enum(["already_registered", "conflict", "completed", "superseded", "pending", "verified", "expired", "locked", "not_found"]) }),
]);

/**
 * Inbound-first signup, step two: the claim holder of a verified challenge sets the password. The
 * database claims the challenge once under a per-phone lock and decides whether to create the account,
 * take over an unconfirmed one that never signed in (revoking its sessions), or refuse. The password
 * travels only here, never into the database functions. Failures after the claim release it for retry.
 */
export async function completeSignupVerification(input: unknown, db: ServiceDb | null = serviceDb()): Promise<VerificationResult<SignupCompletion>> {
  const parsed = completeInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues.some(issue => issue.path[0] === "password") ? "weak_password" : "invalid_request");
  if (!db) return fail("unavailable");
  const claimHash = hashSecret(parsed.data.claim);
  const { data, error } = await db.rpc("claim_signup_whatsapp_verification", { p_id: parsed.data.id, p_claim_hash: claimHash });
  const result = claimed.safeParse(data);
  if (error || !result.success) return fail("unavailable");
  const claim = result.data;
  if (claim.status !== "create" && claim.status !== "replace") return fail(claim.status === "verified" ? "unavailable" : claim.status);

  const attributes = { password: parsed.data.password, phone_confirm: true, user_metadata: { full_name: claim.fullName } };
  const write = claim.status === "create"
    ? await db.auth.admin.createUser({ phone: claim.phone, ...attributes })
    : await db.auth.admin.updateUserById(claim.userId, attributes);
  if (write.error) {
    await db.rpc("release_signup_whatsapp_verification", { p_id: parsed.data.id, p_claim_hash: claimHash });
    return fail(/password/i.test(write.error.message) ? "weak_password" : "unavailable");
  }
  return { ok: true, data: { phone: claim.phone } };
}

export async function startParentVerification(phoneInput: unknown, deps = { db: serviceDb(), inbound: whatsappInboundConfig() }): Promise<VerificationResult<ParentChallenge>> {
  const authority = await cookieAuthority();
  if (!authority) return fail("not_authenticated");
  return startParentVerificationFor(authority.userId, phoneInput, deps);
}

/**
 * Opens a parent link for an already authenticated ordinary session (cookie or bearer). `userId` must
 * come from that verified authority, never from the request body.
 */
export async function startParentVerificationFor(userId: string, phoneInput: unknown, deps = { db: serviceDb(), inbound: whatsappInboundConfig() }): Promise<VerificationResult<ParentChallenge>> {
  const phone = typeof phoneInput === "string" ? normalizeEgyptianPhone(phoneInput) : null;
  if (!phone) return fail("invalid_phone");
  if (!deps.db || !deps.inbound) return fail("unavailable");
  const token = newChallengeToken("parent_phone");
  const { data, error } = await deps.db.rpc("start_parent_whatsapp_verification", { p_user_id: userId, p_phone: phone, p_token_hash: hashSecret(token) });
  if (error) return fail("unavailable");
  const result = started.safeParse(data);
  if (!result.success) return fail(refused.safeParse(data).data?.status ?? "unavailable");
  const { id, expiresAt, retryAt } = result.data;
  return { ok: true, data: { id, phone, link: challengeLink(deps.inbound.number, "parent_phone", token), expiresAt, retryAt } };
}

const parentStatus = z.union([
  z.object({ status: z.literal("none") }),
  z.object({ status: z.enum(["pending", "verified", "expired", "locked", "superseded"]), id: z.guid(), phone: z.string(), expiresAt: z.string(), retryAt: z.string() }),
]);

/** The caller's latest parent link. The link itself is not stored, so a lost one is replaced with a new link. */
export async function readParentVerification(db: ServiceDb | null = serviceDb()): Promise<VerificationResult<ParentStatus>> {
  const authority = await cookieAuthority();
  if (!authority) return fail("not_authenticated");
  return readParentVerificationFor(authority.userId, db);
}

export async function readParentVerificationFor(userId: string, db: ServiceDb | null = serviceDb()): Promise<VerificationResult<ParentStatus>> {
  if (!db) return fail("unavailable");
  const { data, error } = await db.rpc("parent_whatsapp_verification_status", { p_user_id: userId });
  const result = parentStatus.safeParse(data);
  return error || !result.success ? fail("unavailable") : { ok: true, data: result.data };
}

export async function cancelParentVerification(id: unknown, db: ServiceDb | null = serviceDb()): Promise<VerificationResult<boolean>> {
  const authority = await cookieAuthority();
  if (!authority) return fail("not_authenticated");
  return cancelParentVerificationFor(authority.userId, id, db);
}

/** Withdraws only the caller's own open link; another account's id changes nothing and answers false. */
export async function cancelParentVerificationFor(userId: string, id: unknown, db: ServiceDb | null = serviceDb()): Promise<VerificationResult<boolean>> {
  if (!z.guid().safeParse(id).success) return fail("invalid_request");
  if (!db) return fail("unavailable");
  const { data, error } = await db.rpc("cancel_parent_whatsapp_verification", { p_user_id: userId, p_id: id as string });
  return error ? fail("unavailable") : { ok: true, data: Boolean(data) };
}

export const parentLinkAvailable = (env: Record<string, string | undefined> = process.env, inbound: InboundConfig | null = whatsappInboundConfig(env)) =>
  signupMode(env, inbound) === "inbound";

/**
 * Webhook consumer: inbound text messages to Edra's verification number that carry a challenge.
 * Messages to any other business number, or without a challenge, are ignored. Each provider message is
 * consumed at most once in the database. Returns false when a write failed so Meta redelivers.
 */
export async function consumeInboundVerifications(payload: unknown, deps: { db: ServiceDb | null; inbound: InboundConfig | null } = { db: serviceDb(), inbound: whatsappInboundConfig() }): Promise<boolean> {
  if (!deps.inbound) return true;
  const candidates = inboundTexts(payload).flatMap(message => {
    if (message.phoneNumberId !== deps.inbound!.phoneNumberId) return [];
    const challenge = parseChallengeToken(message.body);
    return challenge ? [{ message, challenge }] : [];
  });
  if (!candidates.length) return true;
  if (!deps.db) return false;
  for (const { message, challenge } of candidates) {
    const { error } = await deps.db.rpc("consume_whatsapp_verification", {
      p_message_id: message.messageId, p_sender: message.from, p_purpose: challenge.purpose,
      p_token_hash: hashSecret(challenge.token), p_sent_at: message.sentAt.toISOString(),
    });
    if (error) return false;
  }
  return true;
}
