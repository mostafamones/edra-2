import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { Authority } from "@/lib/supabase/authority";
import { sessionActor } from "./data";
import { failure, failureFromDatabase } from "./errors";
import type { EndResult } from "./types";

const endSchema = z.object({ academyId: z.guid(), sessionId: z.guid() });

/** Ends a live session as `authority` (token callers), or as the request's cookie session when omitted. */
export async function runEndSession(value: unknown, authority?: Authority | null): Promise<EndResult> {
  const parsed = endSchema.safeParse(value);
  if (!parsed.success) return failure("validation");
  const { academyId, sessionId } = parsed.data;
  const actor = await sessionActor(academyId, authority);
  if (!actor) return failure("forbidden");
  try {
    const { data, error } = await actor.db.rpc("end_session", { p_academy_id: academyId, p_session_id: sessionId });
    if (error) return failureFromDatabase(error);
    return { ok: true, outcome: data === "already_ended" ? "already_ended" : "ended" };
  } catch {
    return failure("unavailable");
  }
}
