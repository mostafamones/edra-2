import "@tanstack/react-start/server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { Authority } from "@/lib/supabase/authority";
import type { PendingAction } from "./grants";

/**
 * Shared pieces of the staff tools. Every tool runs as the connected member (their own Supabase session), so domain
 * functions and the database recheck membership, role, scope, tenant and versions exactly as in the web app.
 */

/** A message the domain already wrote for people; safe to return to the assistant as is. */
export class ToolMessage extends Error {}

type Academy = { id: string; name: string; slug: string; role: string };
export type StaffToolContext = {
  authority: Authority;
  canEdit: boolean;
  academy: (id?: string) => Academy;
  pending: {
    put(action: string, academyId: string, input: unknown, preview: Record<string, unknown>): Promise<Record<string, unknown>>;
    take(id: string): Promise<PendingAction | null>;
  };
};
export type Respond = (run: () => Record<string, unknown> | Promise<Record<string, unknown>>) => Promise<CallToolResult>;
/** Runs a confirmed action's stored input. */
export type Executor = (context: StaffToolContext, academy: string, input: never) => Promise<Record<string, unknown>>;
export type ToolKit = {
  server: McpServer; context: StaffToolContext; respond: Respond;
  /** Tool options for reads and for changes (changes need the write opt-in). */
  read: { annotations: typeof readOnly; _meta: { securitySchemes: unknown } };
  write: (annotations: Annotations) => { annotations: Annotations; _meta: { securitySchemes: unknown } };
  /** The academy id after checking the member is currently staff there. */
  academy: (id?: string) => string;
};

export const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
export const lowRisk = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
/** Prepare tools only read and store a pending action; the change happens in confirm_action. */
export const prepares = { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false };
export const confirms = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };
type Annotations = typeof lowRisk;

export const academyId = z.guid().optional().describe("Academy id; optional when you are staff at one academy.");
export const version = z.number().int().min(1);

const STATUS: Record<number, string> = {
  400: "Check the request and try again.", 401: "Sign in again to continue.", 403: "You don’t have access to this.",
  404: "Not found in this academy.", 500: "Edra could not complete the request.",
};
type Failure = { ok: false; message?: string; status?: number };
/** Returns a successful domain result, or throws its people-facing message. */
export function check<T extends { ok: boolean }>(result: T): Exclude<T, { ok: false }> {
  if (result.ok) return result as Exclude<T, { ok: false }>;
  const failure = result as unknown as Failure;
  throw new ToolMessage(failure.message ?? STATUS[failure.status ?? 500] ?? STATUS[500]);
}
/** `check` for results that carry their payload in `data` or `value`. */
export function unwrap<T>(result: { ok: true; data: T } | { ok: true; value: T } | Failure): T {
  const ok = check(result as { ok: boolean }) as { data?: T; value?: T };
  return ("data" in ok ? ok.data : ok.value) as T;
}

export function audit(context: StaffToolContext, academy: string, action: string, target: string) {
  // No titles, bodies, marks or student names: who did what to which record.
  console.info("edra.mcp.action", { userId: context.authority.userId, academyId: academy, action, target });
}
