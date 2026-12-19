import "@tanstack/react-start/server-only";

import { createHmac } from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { publicEnv } from "@/lib/env/public";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Database state for native password recovery, written only with the service role
 * (migration 20261226120000): verification attempt limits per requester and per phone, and the
 * single-use ledger of sealed recovery tickets. Requester addresses and phone numbers are stored only
 * as keyed hashes. Every call fails closed: a store error refuses the step.
 */

type ServiceDb = ReturnType<typeof createClient<Database>>;

export type RecoveryStore = {
  /** Records an attempt, or reports the wait in seconds when a limit is reached. Null on store failure. */
  beginVerification(requester: string, phone: string): Promise<{ allowed: true } | { allowed: false; retryAfter: number } | null>;
  issue(id: string, userId: string, expiresAt: string): Promise<boolean>;
  claim(id: string, claimId: string): Promise<"claimed" | "unavailable" | "error">;
  release(id: string, claimId: string): Promise<boolean>;
  spend(id: string, claimId: string): Promise<boolean>;
};

const begun = z.union([
  z.object({ status: z.literal("allowed") }),
  z.object({ status: z.literal("throttled"), retryAfter: z.number().int().positive() }),
]);

function keyedHash(secret: string, purpose: string, value: string) {
  return createHmac("sha256", secret).update(`edra-native-recovery:${purpose}:${value}`, "utf8").digest("hex");
}

/**
 * The requester for anonymous limits: Cloudflare's `CF-Connecting-IP`, which the edge sets and clients
 * cannot supply. Client-controlled forwarding headers are ignored; without the edge header every
 * request shares one bucket.
 */
export function requesterAddress(request: Request) {
  return request.headers.get("cf-connecting-ip")?.trim().slice(0, 100) || "unknown";
}

export function createRecoveryStore(env: Record<string, string | undefined> = process.env, db?: ServiceDb): RecoveryStore | null {
  const secret = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!secret) return null;
  const client = db ?? createClient<Database>(publicEnv.supabaseUrl, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const flag = async (call: PromiseLike<{ data: unknown; error: unknown }>) => {
    const { data, error } = await call;
    return !error && data === true;
  };
  return {
    async beginVerification(requester, phone) {
      const { data, error } = await client.rpc("begin_recovery_verification", {
        p_requester_hash: keyedHash(secret, "requester", requester), p_phone_hash: keyedHash(secret, "phone", phone),
      });
      const result = begun.safeParse(data);
      if (error || !result.success) return null;
      return result.data.status === "allowed" ? { allowed: true } : { allowed: false, retryAfter: result.data.retryAfter };
    },
    issue: (id, userId, expiresAt) => flag(client.rpc("issue_recovery_ticket", { p_id: id, p_user_id: userId, p_expires_at: expiresAt })),
    async claim(id, claimId) {
      const { data, error } = await client.rpc("claim_recovery_ticket", { p_id: id, p_claim_id: claimId });
      if (error) return "error";
      return data === true ? "claimed" : "unavailable";
    },
    release: (id, claimId) => flag(client.rpc("release_recovery_ticket", { p_id: id, p_claim_id: claimId })),
    spend: (id, claimId) => flag(client.rpc("spend_recovery_ticket", { p_id: id, p_claim_id: claimId })),
  };
}
