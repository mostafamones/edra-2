import "@tanstack/react-start/server-only";

import { createHash, randomBytes, randomUUID } from "node:crypto";

import { z } from "zod";

import { platformOrigin } from "@/lib/routing";
import { bearerAuthority, type Authority } from "@/lib/supabase/authority";

import { developmentConfig, type DevelopmentConfig } from "../config";
import { open, seal, type SealContext } from "../crypto";
import { cookieSession, registeredRuns, rpc, sessionIdOf } from "../service";

/**
 * Terminal grants for the developer data CLI (docs/technical/dev-data-cli.md): browser consent issues a two-minute
 * authorization code to a loopback callback; the CLI redeems it with its S256 PKCE verifier for an opaque token.
 * The server keeps the developer's access token sealed in the registry; neither it nor the refresh token or cookies
 * reach the terminal. Every request re-checks the grant, allowlist, project, ready run and bound session.
 */

export const REDIRECT = /^http:\/\/127\.0\.0\.1:(\d{4,5})\/callback$/;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9_-]{16,128}$/;
export const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
export const CREDENTIAL = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;
const FIELDS = ["response_type", "redirect_uri", "state", "code_challenge", "code_challenge_method"] as const;
const noStore = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
export const s256 = (verifier: string) => createHash("sha256").update(verifier, "utf8").digest("base64url");
const grantContext = (config: DevelopmentConfig, runId: string, grantId: string): SealContext =>
  ({ purpose: "cli-grant", projectRef: config.projectRef, runId, subject: grantId });

/** Developer mode configuration, only while the staff origin is the local development app (never a tunnel or host). */
export function cliConfig(): DevelopmentConfig | null {
  const config = developmentConfig();
  if (!config) return null;
  const staff = new URL(platformOrigin("staff"));
  return staff.protocol === "http:" && staff.hostname === "app.edra.localhost" ? config : null;
}
export const localRequest = (request: Request) => new URL(request.url).origin === platformOrigin("staff");

export type ConsentRequest = { redirectUri: string; state: string; challenge: string; fields: [string, string][] };
export function parseConsent(params: URLSearchParams): ConsentRequest | null {
  if (FIELDS.some((key) => params.getAll(key).length !== 1)) return null;
  const redirectUri = params.get("redirect_uri")!, state = params.get("state")!, challenge = params.get("code_challenge")!;
  const port = Number(REDIRECT.exec(redirectUri)?.[1] ?? 0);
  if (params.get("response_type") !== "code" || params.get("code_challenge_method") !== "S256" || port < 1024 || port > 65535
    || !STATE.test(state) || !CHALLENGE.test(challenge)) return null;
  return { redirectUri, state, challenge, fields: FIELDS.map((key) => [key, params.get(key)!]) };
}

export type CliConsent =
  | { status: "unavailable" | "invalid" | "sign-in" | "forbidden" }
  | { status: "ready"; fields: [string, string][]; runs: { id: string; academySlug: string }[] };

/** The consent page's data. Only allowlisted developers see their registered ready runs. */
export async function loadCliConsent(query: string): Promise<CliConsent> {
  const config = cliConfig();
  if (!config) return { status: "unavailable" };
  const consent = parseConsent(new URLSearchParams(query));
  if (!consent) return { status: "invalid" };
  const { claims } = await cookieSession();
  if (!claims) return { status: "sign-in" };
  if (!config.developerIds.has(claims.sub)) return { status: "forbidden" };
  const runs = await registeredRuns(config, claims.sub);
  return { status: "ready", fields: consent.fields, runs: runs.map((run) => ({ id: run.id, academySlug: run.academy_slug })) };
}

export async function readForm(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded") return null;
  const text = await request.text();
  if (text.length > 4096) return null;
  const params = new URLSearchParams(text);
  return [...params.keys()].some((key) => params.getAll(key).length > 1) ? null : params;
}

/** Bounded JSON from a terminal client: no browser origin, no cookies needed. */
export async function readMachineJson(request: Request, limit = 65_536): Promise<unknown | null> {
  // Browsers always send one of these on a cross-site or scripted POST; the terminal sends neither.
  if (request.headers.has("origin") || request.headers.has("sec-fetch-site")) return null;
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return null;
  const text = await request.text();
  if (text.length > limit) return null;
  try { return JSON.parse(text); } catch { return null; }
}

export function toCallback(redirectUri: string, state: string, result: { code: string } | { error: string }) {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries({ ...result, state })) url.searchParams.set(key, value);
  return new Response(null, { status: 303, headers: { ...noStore, Location: url.href } });
}

/** POST /api/development/cli/authorize — the consent form. Issues a single-use code to the loopback callback. */
export async function cliAuthorizePost(request: Request) {
  const config = cliConfig();
  if (!config || !localRequest(request)) return new Response(null, { status: 404, headers: noStore });
  if (request.headers.get("origin") !== platformOrigin("staff") || request.headers.get("sec-fetch-site") === "cross-site") {
    return new Response(null, { status: 403, headers: noStore });
  }
  const input = await readForm(request);
  const consent = input && parseConsent(input);
  if (!input || !consent) return new Response(null, { status: 400, headers: noStore });
  const deny = (reason = "access_denied") => toCallback(consent.redirectUri, consent.state, { error: reason });
  if (input.get("decision") === "deny") return deny();
  const runId = input.get("run_id");
  if (input.get("decision") !== "allow" || !z.guid().safeParse(runId).success) return new Response(null, { status: 400, headers: noStore });

  const { db, claims } = await cookieSession();
  if (!claims || !config.developerIds.has(claims.sub)) return deny();
  // Only the verified access token of this exact session is retained, sealed; the refresh token never leaves the browser.
  const { data } = await db.auth.getSession();
  const session = data.session;
  if (!session?.expires_at || session.user.id !== claims.sub || sessionIdOf(session.access_token) !== claims.session_id) return deny();
  const verified = await bearerAuthority(session.access_token);
  if (verified?.userId !== claims.sub) return deny();

  const grantId = randomUUID();
  const secret = randomBytes(32).toString("base64url");
  const opened = await rpc<string>(config, "dev_cli_grant_open", {
    p_grant_id: grantId, p_developer_id: claims.sub, p_run_id: runId, p_project_ref: config.projectRef,
    p_session_id: claims.session_id, p_redirect_uri: consent.redirectUri, p_code_challenge: consent.challenge,
    p_code_hash: sha256(secret), p_sealed_token: seal(config.key, session.access_token, grantContext(config, runId!, grantId)),
    p_expires_at: new Date(session.expires_at * 1000).toISOString(),
  }).catch(() => "unavailable");
  if (opened !== "opened") return deny(opened);
  console.info("edra.dev_cli.granted", { developerId: claims.sub, runId, grantId });
  return toCallback(consent.redirectUri, consent.state, { code: `${grantId}.${secret}` });
}

const tokenBody = z.object({ code: z.string().regex(CREDENTIAL), code_verifier: z.string().regex(VERIFIER), redirect_uri: z.string().regex(REDIRECT) }).strict();

/** POST /api/development/cli/token — redeems a code once with its PKCE verifier. */
export async function cliTokenPost(request: Request) {
  const config = cliConfig();
  if (!config || !localRequest(request)) return Response.json({ error: "unavailable" }, { status: 404, headers: noStore });
  const body = tokenBody.safeParse(await readMachineJson(request, 4096));
  if (!body.success) return Response.json({ error: "invalid_request" }, { status: 400, headers: noStore });
  const [, grantId, secret] = CREDENTIAL.exec(body.data.code)!;
  const token = randomBytes(32).toString("base64url");
  const result = await rpc<{ run_id: string; expires_at: string } | null>(config, "dev_cli_grant_exchange", {
    p_grant_id: grantId, p_code_hash: sha256(secret), p_code_challenge: s256(body.data.code_verifier),
    p_redirect_uri: body.data.redirect_uri, p_token_hash: sha256(token),
  }).catch(() => undefined);
  if (result === undefined) return Response.json({ error: "temporarily_unavailable" }, { status: 503, headers: noStore });
  if (!result) return Response.json({ error: "invalid_grant" }, { status: 400, headers: noStore });
  return Response.json({ access_token: `${grantId}.${token}`, token_type: "Bearer", run_id: result.run_id, expires_at: result.expires_at }, { headers: noStore });
}

function bearer(request: Request) {
  const match = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "");
  const parts = match && CREDENTIAL.exec(match[1]);
  return parts ? { grantId: parts[1], tokenHash: sha256(parts[2]) } : null;
}

/** POST /api/development/cli/revoke — ends the presented grant. Always succeeds for a well-formed token. */
export async function cliRevokePost(request: Request) {
  const config = cliConfig();
  if (!config || !localRequest(request)) return Response.json({ error: "unavailable" }, { status: 404, headers: noStore });
  const credential = bearer(request);
  if (!credential || request.headers.has("origin")) return Response.json({ error: "unauthorized" }, { status: 401, headers: noStore });
  try {
    await rpc(config, "dev_cli_grant_revoke", { p_grant_id: credential.grantId, p_token_hash: credential.tokenHash });
  } catch {
    return Response.json({ ok: false, error: "unavailable" }, { status: 503, headers: noStore });
  }
  return Response.json({ ok: true }, { headers: noStore });
}

export type CliGrant = {
  id: string; developerId: string; runId: string; academyId: string; academySlug: string; academyName: string; expiresAt: string;
  tokenHash: string; projectRef: string;
};
export type CliContext = { config: DevelopmentConfig; grant: CliGrant; authority: Authority };

/** The live grant and the developer's own Edra authority for a command request, or null. */
export async function authenticateCli(request: Request): Promise<CliContext | null> {
  const config = cliConfig();
  const credential = bearer(request);
  if (!config || !credential || !localRequest(request)) return null;
  const state = await rpc<{
    id: string; developer_id: string; run_id: string; session_id: string; academy_id: string; academy_slug: string; academy_name: string;
    sealed_token: string; expires_at: string;
  } | null>(config, "dev_cli_grant_state", { p_grant_id: credential.grantId, p_token_hash: credential.tokenHash, p_project_ref: config.projectRef });
  if (!state) return null;
  let token: string;
  try { token = open(config.key, state.sealed_token, grantContext(config, state.run_id, state.id)); } catch { return null; }
  const authority = await bearerAuthority(token);
  if (!authority || authority.userId !== state.developer_id || sessionIdOf(token) !== state.session_id) return null;
  return {
    config, authority, grant: {
      id: state.id, developerId: state.developer_id, runId: state.run_id, academyId: state.academy_id, academySlug: state.academy_slug,
      academyName: state.academy_name, expiresAt: state.expires_at, tokenHash: credential.tokenHash, projectRef: config.projectRef,
    },
  };
}
