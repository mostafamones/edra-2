
import "@tanstack/react-start/server-only";
import { env } from "cloudflare:workers";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError } from "@/lib/api/http";
import { publicationResponse, withAssignmentAcademy } from "@/modules/assignments/v1";
import { changeUnit } from "@/modules/content/server";
import { publishResponse } from "@/modules/attendance/v1";
import { withSessionAcademy } from "@/modules/sessions/v1";
import { getRequest } from "@/lib/server/request";
import { cookieAuthority } from "@/lib/supabase/authority";
import { accountKey, accountRequest, config } from "./oauth.server";
import { approvalInput, type Approval } from "./approval";
import type { Activity, ConnectionSummary } from "./account-store";

type ConnectionState = { enabled: false } |
  { enabled: true; url: string; connections: ConnectionSummary[]; activity: Activity[]; approvals: Approval[] };

async function owner(action: "list" | "revoke") {
  const cfg = config();
  const store = env.EDRA_MCP_GRANTS;
  const request = getRequest();
  if (!cfg || !store || new URL(request.url).origin !== cfg.origin) return null;
  if (action === "revoke" && request.headers.get("origin") !== cfg.origin) throw new Error("Invalid request origin.");
  const authority = await cookieAuthority();
  if (!authority) throw new Error("Sign in to manage your connections.");
  const quota = await authority.db.rpc("consume_api_quota", { p_bucket: "api:mcp-connections", p_limit: 60, p_window_seconds: 60 });
  if (quota.error || (quota.data as { allowed?: boolean } | null)?.allowed !== true) throw new Error("Connection settings are unavailable.");
  return { cfg, store, authority, key: await accountKey(cfg, authority.userId) };
}

export async function connectionSettings(): Promise<ConnectionState> {
  const context = await owner("list");
  if (!context) return { enabled: false };
  const { cfg, store, key } = context;
  const response = await accountRequest(store, key, "list");
  if (!response.ok) throw new Error("Connection settings are unavailable.");
  const data = await response.json() as { connections: ConnectionSummary[]; activity: Activity[]; approvals: Approval[] };
  return { enabled: true, url: cfg.resource, ...data };
}

export async function revokeConnection(id: string) {
  const context = await owner("revoke");
  if (!context) throw new Error("Connection settings are unavailable.");
  const { store, key } = context;
  const response = await accountRequest(store, key, "owner-revoke", { id });
  if (!response.ok) throw new Error("Could not revoke the connection.");
  return { ok: true };
}

export async function decideApproval(approvalId: string, approve: boolean) {
  const ownerContext = await owner("revoke");
  if (!ownerContext) throw new Error("Connection settings are unavailable.");
  const { store, key, authority, cfg } = ownerContext;
  const response = await accountRequest(store, key, approve ? "claim-approval" : "decline-approval", { approvalId });
  if (!response.ok) return { ok: false, message: "This request expired, was already reviewed, or its connection was revoked." } as const;
  if (!approve) return { ok: true, message: "Request declined." } as const;
  const { approval, eventId } = await response.json() as { approval: Approval; eventId: string };
  const context: StaffApiContext = { authority, requestId: crypto.randomUUID(), origin: null, methods: "POST" };
  let success = false;
  try {
    const { academyId } = approval;
    const payload = approvalInput.parse(approval.payload);
    if (payload.kind === "publish_lesson") {
      const result = await changeUnit({ academyId, unitId: payload.lesson_id, version: payload.expected_version, action: "publish" }, authority);
      success = result.ok;
      return result.ok ? { ok: true, message: "Lesson published." } as const : { ok: false, message: result.message } as const;
    }
    const request = (body: object) => new Request(cfg.resource, { method: "POST", body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", "Idempotency-Key": payload.idempotency_key },
    });
    const result = payload.kind === "publish_attendance"
      ? await withSessionAcademy(context, payload.session_id, actual => actual === academyId
        ? publishResponse(context, request({ expected_revision: payload.expected_revision }), academyId, payload.session_id)
        : Promise.resolve(apiError(context, "NOT_FOUND")))
      : await withAssignmentAcademy(context, payload.assignment_id, actual => actual === academyId
        ? publicationResponse(context, request({ items: payload.items }), academyId, payload.assignment_id)
        : Promise.resolve(apiError(context, "NOT_FOUND")));
    success = result.ok;
    if (success) return { ok: true, message: "Publication approved." } as const;
    if (result.status === 409) return { ok: false, message: "Edra rejected the publication. Review the latest records before requesting it again." } as const;
    return { ok: false, message: "Edra did not complete the publication. Check the source record before requesting it again." } as const;
  } catch {
    return { ok: false, message: "Couldn’t confirm the outcome. Check the source record before requesting it again." } as const;
  } finally {
    await accountRequest(store, key, "finish", { id: approval.connectionId, eventId, success })
      .catch(() => console.error("edra.mcp.approval_audit_completion_failed"));
  }
}
