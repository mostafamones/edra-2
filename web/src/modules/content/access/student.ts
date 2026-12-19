import "@tanstack/react-start/server-only";
import { z } from "zod";
import type { Authority } from "@/lib/supabase/authority";
import { playbackToken } from "@/lib/video/mux";
import { mediaAdmin } from "../media";
import { grantReceiptSchema, learningError, lessonInput, materialSchema, redeemInput, requestInput } from "./types";

/**
 * Student learning commands shared by the cookie portal (server functions) and the student bearer API. Each runs
 * as the given caller so the database derives the student, annual record, open started year, suspension,
 * publication, audience, access, required order and retry receipt itself. Errors carry a stable `code`
 * (database codes, plus `access_expired`, `material_unavailable` and `provider_unavailable` raised here) while
 * keeping the portal's user-facing messages.
 */

/** Tags a failure with a transport code without changing its message (or its ZodError identity). */
export function withLearningCode(error: unknown, code: string): Error {
  if (error instanceof Error) return Object.assign(error, { code });
  return Object.assign(new Error("Could not complete this action. Please retry."), { code });
}
const failure = (message: string, code: string) => Object.assign(new Error(message), { code });

export type LearningMaterial =
  | { kind: "youtube"; youtubeId: string; expires: number }
  | { kind: "video"; playbackId: string; token: string; expires: number; thumbnailToken: string; storyboardToken: string }
  | { kind: "placeholder"; expires: number }
  | { kind: "document"; url: string; expires: number };

/**
 * Short-lived credentials for one explanation, document or answer item, issued only after
 * `authorize_content_material` confirmed current access for this caller. Video tokens end at the earlier of fifteen
 * minutes and the access expiry; private document links at the earlier of two minutes and the access expiry.
 */
export async function authorizeLearningMaterial(value: unknown, caller: Authority): Promise<LearningMaterial> {
  const input = lessonInput.extend({ itemId: z.guid() }).parse(value);
  const { data, error } = await caller.db.rpc("authorize_content_material", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_item_id: input.itemId });
  learningError(error);
  const material = materialSchema.parse(data);
  const deadline = Math.floor(new Date(material.expiresAt).getTime() / 1000);
  if (!Number.isFinite(deadline)) throw failure("This material is not available.", "material_unavailable");
  if (deadline <= Math.floor(Date.now() / 1000)) throw failure("Your access has expired.", "access_expired");
  if (material.kind === "video" && material.youtubeId) return { kind: "youtube", youtubeId: material.youtubeId, expires: deadline };
  if (material.kind === "video" && material.playbackId) {
    try {
      const playback = playbackToken(material.playbackId, "v", deadline);
      return { kind: "video", playbackId: material.playbackId, token: playback.token, expires: playback.expires,
        thumbnailToken: playbackToken(material.playbackId, "t", deadline).token, storyboardToken: playbackToken(material.playbackId, "s", deadline).token };
    } catch (cause) {
      if (deadline <= Math.floor(Date.now() / 1000)) throw failure("Your access has expired.", "access_expired");
      throw withLearningCode(cause, "provider_unavailable");
    }
  }
  // A ready video without provider media is a placeholder.
  if (material.kind === "video") return { kind: "placeholder", expires: deadline };
  if (material.kind !== "document" || !material.storagePath) throw failure("This material is not available.", "material_unavailable");
  const issued = Math.floor(Date.now() / 1000);
  const ttl = Math.min(120, deadline - issued);
  if (ttl <= 0) throw failure("Your access has expired.", "access_expired");
  const signed = await signDocument(material.storagePath, ttl);
  if (issued + ttl <= Math.floor(Date.now() / 1000)) throw failure("Your access has expired.", "access_expired");
  if (signed.error || !signed.data) throw failure("Could not open this document. Please retry.", "provider_unavailable");
  return { kind: "document", url: signed.data.signedUrl, expires: issued + ttl };
}

async function signDocument(path: string, ttl: number) {
  try {
    return await mediaAdmin().storage.from("content-documents").createSignedUrl(path, ttl);
  } catch (cause) {
    throw withLearningCode(cause, "provider_unavailable");
  }
}

/** Redeems one coupon on the chosen lesson. `requestId` is the retry identity: a replay returns the first receipt. */
export async function redeemLearningCoupon(value: unknown, caller: Authority) {
  const input = redeemInput.parse(value);
  const { data, error } = await caller.db.rpc("redeem_content_coupon", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_code: input.code, p_request_id: input.requestId });
  learningError(error);
  // Business denials are returned (so the attempt throttle survives the rolled-back redemption), not raised.
  if (data && typeof data === "object" && "error" in data && typeof data.error === "string") learningError({ message: data.error });
  return grantReceiptSchema.parse(data);
}

/** Spends the academy's annual 48-hour self-service extension on an expired lesson. Replays return the first receipt. */
export async function extendLearningAccess(value: unknown, caller: Authority) {
  const input = requestInput.parse(value);
  const { data, error } = await caller.db.rpc("extend_my_content_access", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_request_id: input.requestId });
  learningError(error);
  return grantReceiptSchema.parse(data);
}
