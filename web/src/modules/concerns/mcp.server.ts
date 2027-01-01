import "@tanstack/react-start/server-only";

import type { z } from "zod";

import type { Authority } from "@/lib/supabase/authority";
import { concernFailureFromDatabase, type ConcernFailure } from "./errors";
import { concernDetailSchema, concernInboxSchema, concernSearchSchema, concernThreadSchema } from "./validation";

/**
 * Concern reads for the MCP connection, through the same database functions as the panel and `/api/v1`, so
 * participation and live membership are rechecked there. Reading never moves the member's read receipt.
 */

type Result<T> = { ok: true; data: T } | ConcernFailure;

async function read<S extends z.ZodType>(run: PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>, schema: S): Promise<Result<z.infer<S>>> {
  const { data, error } = await run;
  if (error) return concernFailureFromDatabase(error);
  return { ok: true, data: schema.parse(data) };
}

export function listConcernInbox(authority: Authority, academyId: string, page: { status?: "ongoing" | "settled"; limit: number; beforeUpdatedAt?: string; beforeId?: string }) {
  return read(authority.db.rpc("concern_inbox", {
    p_academy_id: academyId, p_status: page.status, p_limit: page.limit, p_before_updated_at: page.beforeUpdatedAt, p_before_id: page.beforeId,
  }), concernInboxSchema);
}

export function searchConcernThreads(authority: Authority, academyId: string, query: string) {
  return read(authority.db.rpc("search_concerns", { p_academy_id: academyId, p_query: query }), concernSearchSchema);
}

export function readConcern(authority: Authority, academyId: string, concernId: string) {
  return read(authority.db.rpc("concern_detail", { p_academy_id: academyId, p_concern_id: concernId }), concernDetailSchema);
}

/** Fifty messages before `beforeSeq` (the newest when omitted), oldest first. */
export function readConcernMessages(authority: Authority, academyId: string, concernId: string, beforeSeq?: number) {
  return read(authority.db.rpc("concern_messages_page", { p_academy_id: academyId, p_concern_id: concernId, p_before_seq: beforeSeq, p_limit: 50 }), concernThreadSchema);
}
