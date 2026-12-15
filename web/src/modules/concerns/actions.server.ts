import "@tanstack/react-start/server-only";

import type { Authority } from "@/lib/supabase/authority";
import type { ConcernFailure } from "./errors";
import { concernFailure } from "./errors";
import { runConcernCommand } from "./server";
import {
  addParticipantsInput, concernLinksSchema, updateLinksInput, concernStateSchema, linkInput, muteInput, recoverInput, removeParticipantInput, renameInput, reopenInput, settleInput, type ConcernState,
  concernMessageSchema, createConcernInput, startDirectInput, deleteMessageInput, editMessageInput, markReadInput, reactionInput, sendMessageInput,
  type ConcernMessage,
} from "./validation";
import { z } from "zod";

export type ConcernMessageResult = { ok: true; message: ConcernMessage } | ConcernFailure;
export type CreateConcernResult = { ok: true; concernId: string; academyId?: string; message: ConcernMessage } | ConcernFailure;
export type MarkReadResult = { ok: true; lastReadSeq: number; readAt: string | null } | ConcernFailure;

export type ConcernStateResult = { ok: true; state: ConcernState } | ConcernFailure;
const toState = (data: unknown) => ({ ok: true as const, state: concernStateSchema.parse(data) });

const toMessage = (data: unknown) => ({ ok: true as const, message: concernMessageSchema.parse(data) });

/**
 * Minimum creation for messaging (Owner, Head Admin, Admin). Ids are chosen by the caller, so a
 * retried request returns the concern and opening message it already created.
 */
export async function createConcern(value: unknown, authority?: Authority): Promise<CreateConcernResult> {
  const parsed = createConcernInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  const args = {
    p_academy_id: v.academyId, p_concern_id: v.concernId, p_message_id: v.messageId, p_title: v.title, p_body: v.body,
    p_participant_ids: v.participantIds, p_whole_team: v.wholeTeam, p_mentions: v.mentions,
  };
  // Concern records chosen at creation are linked in the same transaction; a retry never re-adds removed ones.
  return runConcernCommand((db) => v.records.length ? db.rpc("create_concern_with_records", { ...args, p_records: v.records }) : db.rpc("create_concern", args), (data) => {
    const result = z.object({ concernId: z.string(), message: concernMessageSchema }).parse(data);
    return { ok: true as const, ...result };
  }, true, authority);
}

/** Any staff member. The result names the chat (and its academy) that holds the message, which may be an existing one from another shared academy. */
export async function startDirectConcern(value: unknown, authority?: Authority): Promise<CreateConcernResult> {
  const parsed = startDirectInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("start_direct_concern", {
    p_academy_id: v.academyId, p_concern_id: v.concernId, p_message_id: v.messageId, p_user_id: v.userId, p_body: v.body, p_mentions: v.mentions,
  }), (data) => ({ ok: true as const, ...z.object({ concernId: z.string(), academyId: z.string(), message: concernMessageSchema }).parse(data) }), true, authority);
}

/** Retry with the same `messageId`: the original message comes back, never a duplicate. */
export async function sendConcernMessage(value: unknown, authority?: Authority): Promise<ConcernMessageResult> {
  const parsed = sendMessageInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("send_concern_message", {
    // Null text (a media- or records-only message) is valid SQL input; generated types omit argument nullability.
    p_academy_id: v.academyId, p_concern_id: v.concernId, p_message_id: v.messageId, p_body: v.body as string,
    p_reply_to_id: v.replyToId ?? undefined, p_mentions: v.mentions, p_attachment_ids: v.attachmentIds,
    ...(v.records.length ? { p_records: v.records } : {}),
  }), toMessage, true, authority);
}

/** The author's own message, within five minutes of sending by the database clock. Bound media are kept. */
export async function editConcernMessage(value: unknown, authority?: Authority): Promise<ConcernMessageResult> {
  const parsed = editMessageInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("edit_concern_message", {
    p_academy_id: v.academyId, p_concern_id: v.concernId, p_message_id: v.messageId, p_body: v.body as string, p_mentions: v.mentions,
  }), toMessage, false, authority);
}

export async function deleteConcernMessage(value: unknown, authority?: Authority): Promise<ConcernMessageResult> {
  const parsed = deleteMessageInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  // Retrieval of the message's media stops in the same transaction; scheduled maintenance reclaims bytes.
  return runConcernCommand((db) => db.rpc("delete_concern_message", {
    p_academy_id: v.academyId, p_concern_id: v.concernId, p_message_id: v.messageId,
  }), toMessage, false, authority);
}

export async function setConcernReaction(value: unknown, authority?: Authority): Promise<ConcernMessageResult> {
  const parsed = reactionInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("set_concern_reaction", {
    p_academy_id: v.academyId, p_concern_id: v.concernId, p_message_id: v.messageId, p_emoji: v.emoji, p_on: v.on,
  }), toMessage, false, authority);
}

/** Moves the caller's receipt forward (never back). Allowed on settled concerns. */
export async function markConcernRead(value: unknown, authority?: Authority): Promise<MarkReadResult> {
  const parsed = markReadInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("mark_concern_read", { p_academy_id: v.academyId, p_concern_id: v.concernId, p_seq: v.seq }),
    (data) => ({ ok: true as const, ...z.object({ lastReadSeq: z.number().int(), readAt: z.string().nullable() }).parse(data) }), false, authority);
}

/**
 * Lifecycle and membership commands: participating Owner/Head Admin/Admin, ongoing only (except
 * reading). `requestId` is generated once per attempt so a retry returns the completed result.
 */
export async function addConcernParticipants(value: unknown, authority?: Authority): Promise<ConcernStateResult> {
  const parsed = addParticipantsInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("add_concern_participants", {
    p_academy_id: v.academyId, p_concern_id: v.concernId, p_user_ids: v.userIds, p_request_id: v.requestId,
  }), toState, true, authority);
}

export async function removeConcernParticipant(value: unknown, authority?: Authority): Promise<ConcernStateResult> {
  const parsed = removeParticipantInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("remove_concern_participant", {
    p_academy_id: v.academyId, p_concern_id: v.concernId, p_user_id: v.userId, p_request_id: v.requestId,
  }), toState, false, authority);
}

/** Refused as `stale` when the concern's lifecycle moved on since `expectedVersion`. */
export async function settleConcern(value: unknown, authority?: Authority): Promise<ConcernStateResult> {
  const parsed = settleInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("settle_concern", {
    p_academy_id: v.academyId, p_concern_id: v.concernId, p_outcome: v.outcome, p_expected_version: v.expectedVersion, p_request_id: v.requestId,
  }), toState, true, authority);
}

export async function reopenConcern(value: unknown, authority?: Authority): Promise<ConcernStateResult> {
  const parsed = reopenInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("reopen_concern", {
    p_academy_id: v.academyId, p_concern_id: v.concernId, p_reason: v.reason, p_expected_version: v.expectedVersion, p_request_id: v.requestId,
  }), toState, true, authority);
}

/** Participating leadership, ongoing only. Renaming to the current title changes nothing. */
export async function renameConcern(value: unknown, authority?: Authority): Promise<ConcernStateResult> {
  const parsed = renameInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("rename_concern", {
    p_academy_id: v.academyId, p_concern_id: v.concernId, p_title: v.title, p_request_id: v.requestId,
  }), toState, false, authority);
}

/** Academy Owner only: joins a concern by its id, audited, even when settled. */
export async function recoverConcern(value: unknown, authority?: Authority): Promise<ConcernStateResult> {
  const parsed = recoverInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("recover_concern", {
    p_academy_id: v.academyId, p_concern_id: v.concernId, p_request_id: v.requestId,
  }), toState, false, authority);
}

/** Mutes or unmutes ordinary message alerts for the caller only. Mentions and lifecycle alerts continue. */
export async function setConcernMuted(value: unknown, authority?: Authority): Promise<{ ok: true; muted: boolean } | ConcernFailure> {
  const parsed = muteInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("set_concern_muted", { p_academy_id: v.academyId, p_concern_id: v.concernId, p_muted: v.muted }),
    (data) => ({ ok: true as const, ...z.object({ muted: z.boolean() }).parse(data) }), false, authority);
}

export type ConcernLinksResult = { ok: true; links: z.infer<typeof concernLinksSchema> } | ConcernFailure;
const toLinks = (data: unknown) => ({ ok: true as const, links: concernLinksSchema.parse(data) });

/**
 * Concern settings: participating management, ongoing formal concerns only. Removals, then additions, in one
 * transaction; each change is a history event. Added records must currently exist in the academy; adding a linked record
 * or removing a missing one changes nothing, so a retry is safe. At most 50 per concern.
 */
export async function updateConcernLinks(value: unknown, authority?: Authority): Promise<ConcernLinksResult> {
  const parsed = updateLinksInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("update_concern_links", { p_academy_id: v.academyId, p_concern_id: v.concernId, p_add: v.add, p_remove: v.remove }), toLinks, false, authority);
}

/** One record through the concern-settings rule (`updateConcernLinks`); linking twice changes nothing. */
export async function linkConcernEntity(value: unknown, authority?: Authority): Promise<ConcernLinksResult> {
  const parsed = linkInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("link_concern_entity", { p_academy_id: v.academyId, p_concern_id: v.concernId, p_kind: v.kind, p_entity_id: v.entityId }), toLinks, false, authority);
}

/** One record through the concern-settings rule (`updateConcernLinks`); unlinking a missing link changes nothing. */
export async function unlinkConcernEntity(value: unknown, authority?: Authority): Promise<ConcernLinksResult> {
  const parsed = linkInput.safeParse(value);
  if (!parsed.success) return concernFailure("validation");
  const v = parsed.data;
  return runConcernCommand((db) => db.rpc("unlink_concern_entity", { p_academy_id: v.academyId, p_concern_id: v.concernId, p_kind: v.kind, p_entity_id: v.entityId }), toLinks, false, authority);
}
