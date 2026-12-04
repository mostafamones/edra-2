import "@tanstack/react-start/server-only";

import { z } from "zod";

import { whatsappConfig } from "@/lib/messaging/whatsapp";
import { afterResponse } from "@/lib/server/after-response";
import { academyMember } from "@/lib/supabase/membership";

import type { FamilyResult } from "./types";

const fail = (code: string, message: string) => ({ ok: false as const, code, message });
const forbidden = () => fail("forbidden", "You do not have permission to do this.");
const unavailable = () => fail("unavailable", "Couldn’t reach Edra. Check your connection and try again.");

const settingsSchema = z.object({ enabled: z.boolean(), canManage: z.boolean(), development: z.boolean() });
export type MessageSettings = z.infer<typeof settingsSchema> & { delivery: "live" | "test" | "off" };

// Delivery readiness only; credentials and template ids never leave the server.
const delivery = () => whatsappConfig()?.mode ?? "off";

export async function getMessageSettings(academyId: unknown): Promise<FamilyResult<MessageSettings>> {
  if (typeof academyId !== "string") return fail("validation", "Check the request and try again.");
  const actor = await academyMember(academyId);
  if (!actor) return forbidden();
  const { data, error } = await actor.db.rpc("get_parent_message_settings", { p_academy_id: academyId });
  const parsed = settingsSchema.safeParse(data);
  return error || !parsed.success ? unavailable() : { ok: true, data: { ...parsed.data, delivery: delivery() } };
}

const settingsInput = z.object({ academyId: z.guid(), enabled: z.boolean() });
export async function saveMessageSettings(value: unknown): Promise<FamilyResult<MessageSettings>> {
  const input = settingsInput.safeParse(value);
  if (!input.success) return fail("validation", "Check the request and try again.");
  const actor = await academyMember(input.data.academyId);
  if (!actor) return forbidden();
  const { data, error } = await actor.db.rpc("set_parent_message_settings", { p_academy_id: input.data.academyId, p_enabled: input.data.enabled });
  if (error) return error.message === "forbidden" ? forbidden() : unavailable();
  const parsed = settingsSchema.safeParse(data);
  return parsed.success ? { ok: true, data: { ...parsed.data, delivery: delivery() } } : unavailable();
}

const status = z.enum(["queued", "sending", "accepted", "sent", "delivered", "read", "failed", "uncertain", "stopped"]);
const messageSchema = z.object({
  id: z.string(), recordId: z.string(), studentName: z.string(),
  kind: z.enum(["absence", "absence_correction", "recovery", "result", "result_correction"]),
  title: z.string().nullable(), eventAt: z.string(), createdAt: z.string(), updatedAt: z.string(), status, retryable: z.boolean(),
  // Managers only.
  recipient: z.string().optional(), reason: z.string().nullable().optional(),
  attempts: z.array(z.object({
    attempt: z.number(), recipient: z.string(), requestedAt: z.string(), completedAt: z.string().nullable(),
    outcome: z.string(), errorCode: z.string().nullable(), errorDetail: z.string().nullable(),
  })).optional(),
});
const pageSchema = z.object({ canManage: z.boolean(), items: z.array(messageSchema) });
export type ParentMessage = z.infer<typeof messageSchema>;
export type MessagePage = z.infer<typeof pageSchema>;

const listInput = z.object({ academyId: z.guid(), cursor: z.object({ before: z.iso.datetime({ offset: true }), beforeId: z.guid() }).nullable() });
export async function listMessages(value: unknown): Promise<FamilyResult<MessagePage>> {
  const input = listInput.safeParse(value);
  if (!input.success) return fail("validation", "Check the request and try again.");
  const actor = await academyMember(input.data.academyId);
  if (!actor) return forbidden();
  const { data, error } = await actor.db.rpc("list_parent_messages", {
    p_academy_id: input.data.academyId, p_limit: 25,
    p_before: input.data.cursor?.before, p_before_id: input.data.cursor?.beforeId,
  });
  const parsed = pageSchema.safeParse(data);
  return error || !parsed.success ? unavailable() : { ok: true, data: parsed.data };
}

const retryInput = z.object({ academyId: z.guid(), messageId: z.guid() });
export async function retryMessage(value: unknown): Promise<FamilyResult<boolean>> {
  const input = retryInput.safeParse(value);
  if (!input.success) return fail("validation", "Check the request and try again.");
  const actor = await academyMember(input.data.academyId);
  if (!actor) return forbidden();
  const { data, error } = await actor.db.rpc("retry_parent_message", { p_academy_id: input.data.academyId, p_message_id: input.data.messageId });
  if (error) return error.message === "forbidden" ? forbidden() : unavailable();
  if (!data) return fail("not_retryable", "This message can no longer be retried.");
  // Send now rather than waiting for the next scheduled run.
  afterResponse(async () => (await import("./dispatch.server")).runParentMessageDispatch(1));
  return { ok: true, data: true };
}
