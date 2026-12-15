import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { Authority } from "@/lib/supabase/authority";
import { sendConcernMessage } from "./actions.server";
import { concernFailureFromDatabase, type ConcernFailure } from "./errors";
import { concernInboxSchema, concernLinksSchema, concernThreadSchema, type ConcernLink, type ConcernRecordRef, type ConcernRecordSearchKind } from "./validation";

/**
 * Concern records for trusted server callers acting as one person (the developer data CLI): the same participant-
 * scoped database functions and commands as the panel, so every permission, limit and academy check still applies.
 */

type Result<T> = { ok: true; data: T } | ConcernFailure;

async function read<T>(authority: Authority, name: string, args: Record<string, unknown>, schema: z.ZodType<T>): Promise<Result<T>> {
  const { data, error } = await (authority.db.rpc as (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>)(name, args);
  if (error) return concernFailureFromDatabase(error);
  return { ok: true, data: schema.parse(data) };
}

/** The caller's ongoing concerns in the academy (Staff room first), with whether each takes concern records. */
export async function listRecordConcerns(academyId: string, authority: Authority) {
  const page = await read(authority, "concern_inbox", { p_academy_id: academyId, p_status: "ongoing", p_limit: 50 }, concernInboxSchema);
  if (!page.ok) return page;
  return { ok: true as const, data: page.data.concerns.filter((item) => item.academyId === academyId).map((item) => ({
    id: item.id, title: item.title, staffRoom: item.pinned, direct: item.direct, concernRecords: !item.pinned && !item.direct,
  })) };
}

/** A concern's linked records and the records on its newest messages, resolved for the caller. */
export async function readConcernRecords(academyId: string, concernId: string, authority: Authority) {
  const args = { p_academy_id: academyId, p_concern_id: concernId };
  const [links, page] = await Promise.all([
    read(authority, "concern_links", args, concernLinksSchema),
    read(authority, "concern_messages_page", { ...args, p_limit: 50 }, concernThreadSchema),
  ]);
  if (!links.ok) return links;
  if (!page.ok) return page;
  return { ok: true as const, data: {
    concernRecords: links.data,
    messages: page.data.messages.filter((message) => message.records.length > 0)
      .map((message) => ({ id: message.id, seq: message.seq, body: message.body, deleted: message.deletedAt !== null, records: message.records })),
  } };
}

/** Records of one picker kind in the concern's academy, at most 20. */
export async function searchConcernRecords(academyId: string, concernId: string, kind: ConcernRecordSearchKind, query: string, authority: Authority): Promise<Result<ConcernLink[]>> {
  return read(authority, "concern_link_candidates", { p_academy_id: academyId, p_concern_id: concernId, p_kind: kind, p_query: query }, concernLinksSchema);
}

/** Sends one message with records as the caller. `messageId` is the idempotency key: a retry returns the original. */
export async function sendConcernRecords(input: { academyId: string; concernId: string; messageId: string; body: string | null; records: ConcernRecordRef[] }, authority: Authority) {
  return sendConcernMessage({ ...input, replyToId: null, mentions: [], attachmentIds: [] }, authority);
}
