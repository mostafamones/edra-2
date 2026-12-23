import "@tanstack/react-start/server-only";

import { randomBytes, randomUUID } from "node:crypto";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import { cookies } from "@/lib/server/request";
import { platformOrigin, staffAcademyHref, studentAcademyHref } from "@/lib/routing";

import { CONTROL_COOKIE, type DevelopmentConfig } from "../config";
import { open, seal } from "../crypto";
import { cliConfig, localRequest, sha256 } from "../cli/grants";
import { cookieSession, revokeSession, rpc, sessionIdOf } from "../service";

/**
 * Generated-account sessions for a local agent runner (docs/technical/dev-agent-cli.md). Each session is an ordinary
 * Supabase password session of one generated staff or student account of a ready run. It has application authority
 * only while the registry admits it (edra_private.dev_session_authorized), so roles exercise their real permissions.
 * The tokens reach a browser only through a single-use, two-minute handoff on the local staff origin, and only a
 * browser that holds no other Edra identity (a dedicated agent profile) accepts it.
 */

type Pair = { access_token: string; refresh_token: string };
type Receipt = { id: string; run_id: string; receipt: string };
const noStore = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const SECRET = /^[A-Za-z0-9_-]{43}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const STUDENT = /^account:student:[a-z0-9-]+$/;

const receiptContext = (config: DevelopmentConfig, runId: string, id: string) =>
  ({ purpose: "agent-session", projectRef: config.projectRef, runId, subject: id });

/** Signs the listed sessions out at the provider; returns how many still need it. Authority already ended. */
export async function revokeAgentSessions(config: DevelopmentConfig, sessions: Receipt[]) {
  let pending = 0;
  for (const session of sessions) {
    try {
      await revokeSession(config, JSON.parse(open(config.key, session.receipt, receiptContext(config, session.run_id, session.id))) as Pair);
      await rpc(config, "dev_agent_session_revoked", { p_id: session.id });
    } catch {
      pending++;
    }
  }
  return pending;
}

export type AgentRun = {
  id: string; academy_id: string; academy_slug: string; academy_name: string; recipe_version: string; ready_at: string;
  refreshed_at: string | null; staff: number; students: number;
};
type Targets = {
  staff: { logical_id: string; role: string; display_name: string }[];
  students: { logical_id: string; display_name: string; annual_student_record_id: string; participation_type?: string; shared?: boolean; academies?: string[] }[];
};
type Runner = { id: string; tokenHash: string };

export async function agentRuns(config: DevelopmentConfig, runner: Runner) {
  return rpc<AgentRun[]>(config, "dev_agent_runs", { p_runner_id: runner.id, p_token_hash: runner.tokenHash, p_project_ref: config.projectRef });
}

/** Resolves a run by ID or academy slug among the runner developer's ready runs; anything else is unavailable. */
export async function resolveRun(config: DevelopmentConfig, runner: Runner, academy: string) {
  const runs = await agentRuns(config, runner);
  return runs.find((run) => run.id === academy || run.academy_slug === academy) ?? null;
}

/** Safe persona metadata of one run: generated staff with their current roles and names, and linked students. */
export async function agentPersonas(config: DevelopmentConfig, run: AgentRun) {
  const targets = await rpc<Targets | null>(config, "dev_run_targets", { p_run_id: run.id });
  if (!targets) return null;
  return {
    academy: { runId: run.id, slug: run.academy_slug, name: run.academy_name, recipe: run.recipe_version },
    staff: targets.staff.map((entry) => ({ logicalId: entry.logical_id, role: entry.role, displayName: entry.display_name })),
    students: targets.students.map((entry) => ({
      logicalId: entry.logical_id, displayName: entry.display_name, recordId: entry.annual_student_record_id,
      participationType: entry.participation_type ?? null,
      ...(entry.shared ? { shared: true, academies: entry.academies ?? [] } : {}),
    })),
  };
}

/** A same-origin path on the persona's portal, or the academy home. Never another origin. */
export function destinationFor(slug: string, logicalId: string, path: string | null | undefined) {
  const student = STUDENT.test(logicalId);
  if (!path) return student ? studentAcademyHref(slug) : staffAcademyHref(slug);
  if (!/^\/(?![/\\])[^\s\\]*$/.test(path) || path.length > 1000) return null;
  const origin = platformOrigin(student ? "student" : "staff");
  const url = new URL(path, origin);
  return url.origin === origin ? url.href : null;
}

export type OpenInput = { academy: string; persona: string; path?: string | null; requestId: string; minutes?: number };
export type OpenResult =
  | { ok: true; data: { sessionId: string; reissued: boolean; academy: string; persona: { logicalId: string; role: string; displayName: string }; portal: "staff" | "student"; url: string; handoffUrl: string; handoffExpiresInSeconds: number; expiresAt: string } }
  | { ok: false; error: string };

function handoff(sessionId: string) {
  const secret = randomBytes(32).toString("base64url");
  const url = new URL("/api/development/agent/handoff", platformOrigin("staff"));
  url.searchParams.set("session", sessionId);
  url.searchParams.set("code", secret);
  return { secret, url: url.href };
}

/** Mints (or, for a retried request, reissues) one generated-account session and its single-use handoff. */
export async function openAgentSession(config: DevelopmentConfig, runner: Runner, input: OpenInput): Promise<OpenResult> {
  const run = await resolveRun(config, runner, input.academy);
  if (!run) return { ok: false, error: "run_unavailable" };
  const targets = await agentPersonas(config, run);
  const persona = targets && [...targets.staff.map((s) => ({ ...s })), ...targets.students.map((s) => ({ logicalId: s.logicalId, role: "student", displayName: s.displayName }))]
    .find((entry) => entry.logicalId === input.persona);
  if (!persona) return { ok: false, error: "invalid_target" };
  const destination = destinationFor(run.academy_slug, persona.logicalId, input.path);
  if (!destination) return { ok: false, error: "invalid_path" };
  const portal = STUDENT.test(persona.logicalId) ? "student" as const : "staff" as const;
  const scope = { p_runner_id: runner.id, p_token_hash: runner.tokenHash, p_project_ref: config.projectRef };
  const success = (id: string, url: string, expiresAt: string, reissued: boolean, target: string): OpenResult => ({
    ok: true,
    data: { sessionId: id, reissued, academy: run.academy_slug, persona, portal, url: target, handoffUrl: url, handoffExpiresInSeconds: 120, expiresAt },
  });

  // A retried request (lost response) gets a fresh handoff for the same unredeemed session.
  for (let attempt = 0; attempt < 2; attempt++) {
    const pending = randomUUID();
    const reissue = handoff(pending);
    const prior = await rpc<{ result: string; id?: string; destination?: string; expires_at?: string }>(config, "dev_agent_session_reissue", {
      ...scope, p_request_id: input.requestId, p_handoff_hash: sha256(reissue.secret),
    });
    if (prior.result === "unauthorized") return { ok: false, error: "unauthorized" };
    if (prior.result === "redeemed") return { ok: false, error: "already_redeemed" };
    if (prior.result === "reissued") {
      const url = new URL(reissue.url);
      url.searchParams.set("session", prior.id!);
      return success(prior.id!, url.href, prior.expires_at!, true, prior.destination!);
    }

    const account = await rpc<{ user_id: string; phone: string; credential: string; credential_run_id?: string } | null>(config, "dev_account", {
      p_run_id: run.id, p_logical_id: persona.logicalId,
    });
    if (!account) return { ok: false, error: "invalid_target" };
    const password = open(config.key, account.credential, {
      purpose: "account-password", projectRef: config.projectRef, runId: account.credential_run_id ?? run.id, subject: account.user_id,
    });
    const transient = createSupabaseClient(config.url, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await transient.auth.signInWithPassword({ phone: account.phone, password });
    if (error || !data.session || data.session.user.id !== account.user_id) return { ok: false, error: "sign_in_failed" };
    const pair: Pair = { access_token: data.session.access_token, refresh_token: data.session.refresh_token };
    const id = randomUUID();
    const issued = handoff(id);
    const opened = await rpc<{ result: string; expires_at?: string }>(config, "dev_agent_session_open", {
      p_id: id, ...scope, p_request_id: input.requestId, p_run_id: run.id, p_logical_id: persona.logicalId, p_user_id: account.user_id,
      p_session_id: sessionIdOf(pair.access_token), p_receipt: seal(config.key, JSON.stringify(pair), receiptContext(config, run.id, id)),
      p_handoff_hash: sha256(issued.secret), p_destination: destination, p_minutes: input.minutes ?? 120,
    }).catch((): { result: string; expires_at?: string } => ({ result: "unavailable" }));
    if (opened.result === "opened") return success(id, issued.url, opened.expires_at!, false, destination);
    // Never leave an unrecorded session behind: it has no authority, and its refresh token is dropped here.
    await revokeSession(config, pair).catch(() => {});
    if (opened.result !== "duplicate") return { ok: false, error: opened.result };
    // A concurrent identical request won the key: reissue its handoff instead.
  }
  return { ok: false, error: "conflict" };
}

/** Ends one of the runner's sessions now (authority first, then provider sign-out). */
export async function endAgentSession(config: DevelopmentConfig, runner: Runner, sessionId: string) {
  const ended = await rpc<(Receipt & { provider_revoked: boolean }) | null>(config, "dev_agent_session_end", {
    p_id: sessionId, p_reason: "ended", p_runner_id: runner.id, p_token_hash: runner.tokenHash,
  });
  if (!ended) return { ok: false as const, error: "not_found" };
  const pending = ended.provider_revoked ? 0 : await revokeAgentSessions(config, [ended]);
  return { ok: true as const, data: { sessionId, ended: true, providerSignOutPending: pending > 0 } };
}

function refuse(status: number, message: string) {
  return new Response(`${message}\n`, { status, headers: { ...noStore, "Content-Type": "text/plain; charset=utf-8" } });
}

/**
 * GET /api/development/agent/handoff?session=…&code=… — signs a dedicated agent browser in as the minted session and
 * redirects to its ordinary product URL. A browser holding any other Edra identity (the developer's own session,
 * another account or a Developer mode control) is refused without using the code; an earlier agent session in the
 * same browser is replaced and ended.
 */
export async function agentHandoffGet(request: Request) {
  const config = cliConfig();
  if (!config || !localRequest(request)) return new Response(null, { status: 404, headers: noStore });
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("session") ?? "", code = url.searchParams.get("code") ?? "";
  if (!UUID.test(sessionId) || !SECRET.test(code) || [...url.searchParams.keys()].length !== 2) return refuse(400, "Invalid agent handoff.");
  if ((await cookies()).get(CONTROL_COOKIE)?.value) {
    return refuse(409, "Developer mode is active in this browser. Open agent sessions only in a dedicated agent browser profile.");
  }
  const { db, claims } = await cookieSession();
  let previous: string | null = null;
  if (claims) {
    const current = await rpc<{ agent_session_id: string | null; generated: boolean }>(config, "dev_agent_cookie_session", {
      p_session_id: claims.session_id, p_user_id: claims.sub,
    });
    if (!current.agent_session_id) {
      return refuse(409, "This browser is signed in to another Edra identity. Open agent sessions only in a dedicated agent browser profile.");
    }
    previous = current.agent_session_id;
  }
  const redeemed = await rpc<{ id: string; run_id: string; receipt: string; destination: string } | null>(config, "dev_agent_handoff_redeem", {
    p_session_id: sessionId, p_handoff_hash: sha256(code),
  });
  if (!redeemed) return refuse(410, "This agent handoff was already used, expired or is no longer authorized. Run open again.");
  const pair = JSON.parse(open(config.key, redeemed.receipt, receiptContext(config, redeemed.run_id, redeemed.id))) as Pair;
  const { error } = await db.auth.setSession(pair);
  if (error) {
    // Partial failure: the code is spent and the browser was not signed in. End the session; the runner opens another.
    const ended = await rpc<(Receipt & { provider_revoked: boolean }) | null>(config, "dev_agent_session_end", {
      p_id: redeemed.id, p_reason: "ended", p_runner_id: null, p_token_hash: null,
    }).catch(() => null);
    if (ended) await revokeAgentSessions(config, [ended]);
    return refuse(502, "The agent session could not be signed in. Run open again.");
  }
  if (previous && previous !== redeemed.id) {
    const ended = await rpc<(Receipt & { provider_revoked: boolean }) | null>(config, "dev_agent_session_end", {
      p_id: previous, p_reason: "replaced", p_runner_id: null, p_token_hash: null,
    }).catch(() => null);
    if (ended && !ended.provider_revoked) await revokeAgentSessions(config, [ended]);
  }
  return new Response(null, { status: 303, headers: { ...noStore, Location: redeemed.destination } });
}
