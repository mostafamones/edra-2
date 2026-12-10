import { createHash } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

const api = vi.hoisted(() => ({
  config: vi.fn(),
  origin: vi.fn(() => "http://app.edra.localhost:3000"),
  rpc: vi.fn(),
  cookieSession: vi.fn(),
  registeredRuns: vi.fn(),
  bearerAuthority: vi.fn(),
}));
vi.mock("../config", () => ({ developmentConfig: api.config }));
vi.mock("@/lib/routing", () => ({ platformOrigin: api.origin }));
vi.mock("@/lib/supabase/authority", () => ({ bearerAuthority: api.bearerAuthority }));
vi.mock("../service", () => ({
  rpc: api.rpc, cookieSession: api.cookieSession, registeredRuns: api.registeredRuns,
  sessionIdOf: (token: string) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).session_id,
}));

import { seal } from "../crypto";
import { authenticateCli, cliAuthorizePost, cliConfig, cliRevokePost, cliTokenPost, loadCliConsent, parseConsent, s256 } from "./grants";

const ORIGIN = "http://app.edra.localhost:3000";
const config = { projectRef: "abcdefghijklmnopqrst", key: Buffer.alloc(32, 7), developerIds: new Set(["d0000000-0000-4000-8000-000000000001"]) };
const developer = "d0000000-0000-4000-8000-000000000001";
const runId = "e0000000-0000-4000-8000-000000000001";
const grantId = "f0000000-0000-4000-8000-000000000001";
const jwt = (session: string) => `h.${Buffer.from(JSON.stringify({ session_id: session })).toString("base64url")}.s`;
const consent = { response_type: "code", redirect_uri: "http://127.0.0.1:51234/callback", state: "s".repeat(24), code_challenge: "c".repeat(43), code_challenge_method: "S256" };
const form = (fields: Record<string, string>, headers: Record<string, string> = {}) => new Request(`${ORIGIN}/api/development/cli/authorize`, {
  method: "POST", body: new URLSearchParams(fields).toString(), headers: { Origin: ORIGIN, "Content-Type": "application/x-www-form-urlencoded", ...headers },
});
const json = (path: string, body: unknown, headers: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, {
  method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...headers },
});

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.config.mockReturnValue(config);
  api.origin.mockReturnValue(ORIGIN);
});
afterEach(() => vi.restoreAllMocks());

describe("local-only availability", () => {
  it("is off without developer mode, on a tunnel or https origin, and for other request hosts", async () => {
    expect(cliConfig()).toBe(config);
    api.config.mockReturnValueOnce(null);
    expect(cliConfig()).toBeNull();
    api.origin.mockReturnValue("https://app.edra.example");
    expect(cliConfig()).toBeNull();
    api.origin.mockReturnValue(ORIGIN);
    const tunnel = new Request("http://tunnel.example:3000/api/development/cli/token", { method: "POST" });
    expect((await cliTokenPost(tunnel)).status).toBe(404);
    expect(api.rpc).not.toHaveBeenCalled();
  });
});

describe("consent", () => {
  it("accepts only a loopback callback, S256 and one value per field", () => {
    expect(parseConsent(new URLSearchParams(consent))).not.toBeNull();
    for (const change of [{ redirect_uri: "http://localhost:51234/callback" }, { redirect_uri: "http://127.0.0.1:80/callback" }, { redirect_uri: "https://127.0.0.1:51234/callback" },
      { code_challenge_method: "plain" }, { response_type: "token" }, { state: "short" }]) {
      expect(parseConsent(new URLSearchParams({ ...consent, ...change }))).toBeNull();
    }
    const doubled = new URLSearchParams(consent);
    doubled.append("state", "t".repeat(24));
    expect(parseConsent(doubled)).toBeNull();
  });

  it("shows runs only to an allowlisted developer and asks others to sign in", async () => {
    api.cookieSession.mockResolvedValueOnce({ claims: null });
    expect((await loadCliConsent(new URLSearchParams(consent).toString())).status).toBe("sign-in");
    api.cookieSession.mockResolvedValueOnce({ claims: { sub: "00000000-0000-4000-8000-000000000009", session_id: "x" } });
    expect((await loadCliConsent(new URLSearchParams(consent).toString())).status).toBe("forbidden");
    api.cookieSession.mockResolvedValueOnce({ claims: { sub: developer, session_id: "x" } });
    api.registeredRuns.mockResolvedValueOnce([{ id: runId, academy_slug: "code" }]);
    expect(await loadCliConsent(new URLSearchParams(consent).toString())).toMatchObject({ status: "ready", runs: [{ id: runId, academySlug: "code" }] });
  });

  it("refuses cross-origin form posts and sends a denial to the callback", async () => {
    expect((await cliAuthorizePost(form({ ...consent, decision: "allow", run_id: runId }, { Origin: "http://evil.example" }))).status).toBe(403);
    const denied = await cliAuthorizePost(form({ ...consent, decision: "deny" }));
    expect(denied.status).toBe(303);
    expect(new URL(denied.headers.get("location")!).searchParams.get("error")).toBe("access_denied");
  });

  it("issues a code bound to the session's sealed access token for an allowlisted developer", async () => {
    const token = jwt("a0000000-0000-4000-8000-000000000001");
    api.cookieSession.mockResolvedValue({
      claims: { sub: developer, session_id: "a0000000-0000-4000-8000-000000000001" },
      db: { auth: { getSession: async () => ({ data: { session: { access_token: token, refresh_token: "never-stored", expires_at: Date.now() / 1000 + 3600, user: { id: developer } } } }) } },
    });
    api.bearerAuthority.mockResolvedValue({ userId: developer });
    api.rpc.mockResolvedValue("opened");
    const response = await cliAuthorizePost(form({ ...consent, decision: "allow", run_id: runId }));
    expect(response.status).toBe(303);
    const callback = new URL(response.headers.get("location")!);
    expect(callback.origin + callback.pathname).toBe(consent.redirect_uri);
    expect(callback.searchParams.get("state")).toBe(consent.state);
    const [id, secret] = callback.searchParams.get("code")!.split(".");
    const [, name, args] = api.rpc.mock.calls[0];
    expect(name).toBe("dev_cli_grant_open");
    expect(args).toMatchObject({ p_grant_id: id, p_developer_id: developer, p_run_id: runId, p_project_ref: config.projectRef, p_code_challenge: consent.code_challenge });
    expect(args.p_code_hash).toBe(createHash("sha256").update(secret).digest("hex"));
    expect(JSON.stringify(args)).not.toContain(token);
    expect(JSON.stringify(args)).not.toContain("never-stored");

    api.rpc.mockResolvedValueOnce("not_allowed");
    const refused = await cliAuthorizePost(form({ ...consent, decision: "allow", run_id: runId }));
    expect(new URL(refused.headers.get("location")!).searchParams.get("error")).toBe("not_allowed");
  });

  it("denies a non-allowlisted or mismatched session without creating a grant", async () => {
    api.cookieSession.mockResolvedValueOnce({ claims: { sub: "00000000-0000-4000-8000-000000000009", session_id: "x" } });
    const response = await cliAuthorizePost(form({ ...consent, decision: "allow", run_id: runId }));
    expect(new URL(response.headers.get("location")!).searchParams.get("error")).toBe("access_denied");
    api.cookieSession.mockResolvedValueOnce({
      claims: { sub: developer, session_id: "a0000000-0000-4000-8000-000000000001" },
      db: { auth: { getSession: async () => ({ data: { session: { access_token: jwt("other"), expires_at: 9e9, user: { id: developer } } } }) } },
    });
    await cliAuthorizePost(form({ ...consent, decision: "allow", run_id: runId }));
    expect(api.rpc).not.toHaveBeenCalled();
  });
});

describe("token and revocation", () => {
  const code = `${grantId}.${"x".repeat(43)}`;
  const verifier = "v".repeat(64);

  it("redeems a code with the PKCE challenge of the verifier and refuses browser requests", async () => {
    api.rpc.mockResolvedValueOnce({ run_id: runId, expires_at: "2026-12-10T12:00:00Z" });
    const response = await cliTokenPost(json("/api/development/cli/token", { code, code_verifier: verifier, redirect_uri: consent.redirect_uri }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.access_token).toMatch(new RegExp(`^${grantId}\\.[A-Za-z0-9_-]{43}$`));
    expect(api.rpc.mock.calls[0][2]).toMatchObject({ p_grant_id: grantId, p_code_challenge: s256(verifier), p_token_hash: createHash("sha256").update(body.access_token.split(".")[1]).digest("hex") });

    const browser = await cliTokenPost(json("/api/development/cli/token", { code, code_verifier: verifier, redirect_uri: consent.redirect_uri }, { Origin: ORIGIN }));
    expect(browser.status).toBe(400);
    api.rpc.mockResolvedValueOnce(null);
    expect((await cliTokenPost(json("/api/development/cli/token", { code, code_verifier: verifier, redirect_uri: consent.redirect_uri }))).status).toBe(400);
  });

  it("revokes the presented token only", async () => {
    const token = `${grantId}.${"y".repeat(43)}`;
    const response = await cliRevokePost(json("/api/development/cli/revoke", {}, { Authorization: `Bearer ${token}` }));
    expect(response.status).toBe(200);
    expect(api.rpc).toHaveBeenCalledWith(config, "dev_cli_grant_revoke", { p_grant_id: grantId, p_token_hash: createHash("sha256").update("y".repeat(43)).digest("hex") });
    expect((await cliRevokePost(json("/api/development/cli/revoke", {}))).status).toBe(401);
  });
});

describe("authenticateCli", () => {
  const token = `${grantId}.${"z".repeat(43)}`;
  const request = () => json("/api/development/cli/commands", {}, { Authorization: `Bearer ${token}` });
  const session = "a0000000-0000-4000-8000-000000000001";
  const state = (access: string, overrides: Record<string, unknown> = {}) => ({
    id: grantId, developer_id: developer, run_id: runId, session_id: session, academy_id: "c0000000-0000-4000-8000-000000000001", academy_slug: "code",
    academy_name: "Code", expires_at: "2026-12-10T12:00:00Z",
    sealed_token: seal(config.key, access, { purpose: "cli-grant", projectRef: config.projectRef, runId, subject: grantId }), ...overrides,
  });

  it("returns the developer's own authority for a live grant bound to its session", async () => {
    api.rpc.mockResolvedValueOnce(state(jwt(session)));
    api.bearerAuthority.mockResolvedValueOnce({ userId: developer });
    const context = await authenticateCli(request());
    expect(context?.grant).toMatchObject({ id: grantId, runId, academySlug: "code", projectRef: config.projectRef });
    expect(api.rpc).toHaveBeenCalledWith(config, "dev_cli_grant_state", expect.objectContaining({ p_project_ref: config.projectRef }));
  });

  it("refuses a dead grant, another session, another user, a tampered seal or a malformed token", async () => {
    api.rpc.mockResolvedValueOnce(null);
    expect(await authenticateCli(request())).toBeNull();
    api.rpc.mockResolvedValueOnce(state(jwt("b0000000-0000-4000-8000-000000000002")));
    api.bearerAuthority.mockResolvedValueOnce({ userId: developer });
    expect(await authenticateCli(request())).toBeNull();
    api.rpc.mockResolvedValueOnce(state(jwt(session)));
    api.bearerAuthority.mockResolvedValueOnce({ userId: "00000000-0000-4000-8000-000000000009" });
    expect(await authenticateCli(request())).toBeNull();
    api.rpc.mockResolvedValueOnce(state(jwt(session), { run_id: "e0000000-0000-4000-8000-000000000002" }));
    expect(await authenticateCli(request())).toBeNull();
    const malformed = json("/api/development/cli/commands", {}, { Authorization: "Bearer nope" });
    api.rpc.mockClear();
    expect(await authenticateCli(malformed)).toBeNull();
    expect(api.rpc).not.toHaveBeenCalled();
  });
});
