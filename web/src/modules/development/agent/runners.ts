import "@tanstack/react-start/server-only";

import { randomBytes, randomUUID } from "node:crypto";

import { z } from "zod";

import { platformOrigin } from "@/lib/routing";

import type { DevelopmentConfig } from "../config";
import { CREDENTIAL, REDIRECT, VERIFIER, cliConfig, localRequest, parseConsent, readForm, readMachineJson, s256, sha256, toCallback } from "../cli/grants";
import { cookieSession, rpc } from "../service";
import { revokeAgentSessions } from "./sessions";

/**
 * Local agent runner authorization (docs/technical/dev-agent-cli.md). The allowlisted developer consents once in
 * their own browser; the runner redeems a two-minute code with its S256 PKCE verifier for an opaque, revocable token
 * bound to the developer and the configured development project (at most 30 days). The token carries no developer
 * session: it can only mint generated-account sessions of the developer's ready synthetic runs, rechecked on every use.
 */

const noStore = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const LABEL = /^[\p{L}\p{N} ._:@()-]{1,80}$/u;

export type AgentConsent =
  | { status: "unavailable" | "invalid" | "sign-in" | "forbidden" }
  | { status: "ready"; fields: [string, string][]; label: string };

function consentLabel(params: URLSearchParams) {
  const label = params.get("label")?.trim() || "Local agent";
  return params.getAll("label").length <= 1 && LABEL.test(label) ? label : null;
}

/** The consent page's data. Only allowlisted developers (never generated identities) can authorize a runner. */
export async function loadAgentConsent(query: string): Promise<AgentConsent> {
  const config = cliConfig();
  if (!config) return { status: "unavailable" };
  const params = new URLSearchParams(query);
  const consent = parseConsent(params);
  const label = consentLabel(params);
  if (!consent || !label) return { status: "invalid" };
  const { claims } = await cookieSession();
  if (!claims) return { status: "sign-in" };
  if (!config.developerIds.has(claims.sub)) return { status: "forbidden" };
  return { status: "ready", fields: [...consent.fields, ["label", label]], label };
}

/** POST /api/development/agent/authorize — the consent form. Issues a single-use code to the loopback callback. */
export async function agentAuthorizePost(request: Request) {
  const config = cliConfig();
  if (!config || !localRequest(request)) return new Response(null, { status: 404, headers: noStore });
  if (request.headers.get("origin") !== platformOrigin("staff") || request.headers.get("sec-fetch-site") === "cross-site") {
    return new Response(null, { status: 403, headers: noStore });
  }
  const input = await readForm(request);
  const consent = input && parseConsent(input);
  const label = input && consentLabel(input);
  if (!input || !consent || !label) return new Response(null, { status: 400, headers: noStore });
  const deny = (reason = "access_denied") => toCallback(consent.redirectUri, consent.state, { error: reason });
  if (input.get("decision") === "deny") return deny();
  if (input.get("decision") !== "allow") return new Response(null, { status: 400, headers: noStore });

  const { claims } = await cookieSession();
  if (!claims || !config.developerIds.has(claims.sub)) return deny();
  const runnerId = randomUUID();
  const secret = randomBytes(32).toString("base64url");
  const opened = await rpc<string>(config, "dev_agent_runner_open", {
    p_runner_id: runnerId, p_developer_id: claims.sub, p_project_ref: config.projectRef, p_label: label, p_session_id: claims.session_id,
    p_redirect_uri: consent.redirectUri, p_code_challenge: consent.challenge, p_code_hash: sha256(secret),
  }).catch(() => "unavailable");
  if (opened !== "opened") return deny(opened);
  console.info("edra.dev_agent.authorized", { developerId: claims.sub, runnerId });
  return toCallback(consent.redirectUri, consent.state, { code: `${runnerId}.${secret}` });
}

const tokenBody = z.object({ code: z.string().regex(CREDENTIAL), code_verifier: z.string().regex(VERIFIER), redirect_uri: z.string().regex(REDIRECT) }).strict();

/** POST /api/development/agent/token — redeems a code once with its PKCE verifier. */
export async function agentTokenPost(request: Request) {
  const config = cliConfig();
  if (!config || !localRequest(request)) return Response.json({ error: "unavailable" }, { status: 404, headers: noStore });
  const body = tokenBody.safeParse(await readMachineJson(request, 4096));
  if (!body.success) return Response.json({ error: "invalid_request" }, { status: 400, headers: noStore });
  const [, runnerId, secret] = CREDENTIAL.exec(body.data.code)!;
  const token = randomBytes(32).toString("base64url");
  const result = await rpc<{ expires_at: string } | null>(config, "dev_agent_runner_exchange", {
    p_runner_id: runnerId, p_code_hash: sha256(secret), p_code_challenge: s256(body.data.code_verifier),
    p_redirect_uri: body.data.redirect_uri, p_token_hash: sha256(token),
  }).catch(() => undefined);
  if (result === undefined) return Response.json({ error: "temporarily_unavailable" }, { status: 503, headers: noStore });
  if (!result) return Response.json({ error: "invalid_grant" }, { status: 400, headers: noStore });
  return Response.json({ access_token: `${runnerId}.${token}`, token_type: "Bearer", expires_at: result.expires_at }, { headers: noStore });
}

export function runnerCredential(request: Request) {
  const match = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "");
  const parts = match && CREDENTIAL.exec(match[1]);
  return parts ? { runnerId: parts[1], tokenHash: sha256(parts[2]) } : null;
}

/** POST /api/development/agent/revoke — revokes the runner, ends its sessions at once and signs them out. */
export async function agentRevokePost(request: Request) {
  const config = cliConfig();
  if (!config || !localRequest(request)) return Response.json({ ok: false, error: "unavailable" }, { status: 404, headers: noStore });
  const credential = runnerCredential(request);
  if (!credential || request.headers.has("origin")) return Response.json({ ok: false, error: "unauthorized" }, { status: 401, headers: noStore });
  let pending: { id: string; run_id: string; receipt: string }[];
  try {
    pending = await rpc(config, "dev_agent_runner_revoke", { p_runner_id: credential.runnerId, p_token_hash: credential.tokenHash });
  } catch {
    return Response.json({ ok: false, error: "unavailable" }, { status: 503, headers: noStore });
  }
  // Authority already ended in the database; provider sign-out also drops the refresh tokens.
  const unrevoked = await revokeAgentSessions(config, pending);
  console.info("edra.dev_agent.revoked", { runnerId: credential.runnerId, sessions: pending.length, unrevoked });
  return Response.json({ ok: true, data: { sessionsEnded: pending.length, providerSignOutPending: unrevoked } }, { headers: noStore });
}

export type AgentRunner = { id: string; developerId: string; label: string; createdAt: string; expiresAt: string; tokenHash: string };
export type AgentContext = { config: DevelopmentConfig; runner: AgentRunner };

/** The live runner a command request presents, or null. */
export async function authenticateRunner(request: Request): Promise<AgentContext | null> {
  const config = cliConfig();
  const credential = runnerCredential(request);
  if (!config || !credential || !localRequest(request)) return null;
  const state = await rpc<{ id: string; developer_id: string; label: string; created_at: string; expires_at: string } | null>(
    config, "dev_agent_runner_state", { p_runner_id: credential.runnerId, p_token_hash: credential.tokenHash, p_project_ref: config.projectRef });
  // The server's own allowlist is rechecked too: removing a developer from configuration ends their runners.
  if (!state || !config.developerIds.has(state.developer_id)) return null;
  return {
    config,
    runner: { id: state.id, developerId: state.developer_id, label: state.label, createdAt: state.created_at, expiresAt: state.expires_at, tokenHash: credential.tokenHash },
  };
}
