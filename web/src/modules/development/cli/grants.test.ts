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
import { authenticateCli, cliAuthorizePost, cliConfig, cliRevokePost, cliTokenPost, loadCliConsent, parseConsent, parseRunIds, s256, selectMember } from "./grants";
import { open } from "../crypto";

const ORIGIN = "http://app.edra.localhost:3000";
const config = { projectRef: "abcdefghijklmnopqrst", key: Buffer.alloc(32, 7), developerIds: new Set(["d0000000-0000-4000-8000-000000000001"]) };
const developer = "d0000000-0000-4000-8000-000000000001";
const runId = "e0000000-0000-4000-8000-000000000001";
const runB = "e0000000-0000-4000-8000-000000000002";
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
    expect((await cliAuthorizePost(form({ ...consent, decision: "allow", run_ids: runId }, { Origin: "http://evil.example" }))).status).toBe(403);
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
    const response = await cliAuthorizePost(form({ ...consent, decision: "allow", run_ids: runId }));
    expect(response.status).toBe(303);
    const callback = new URL(response.headers.get("location")!);
    expect(callback.origin + callback.pathname).toBe(consent.redirect_uri);
    expect(callback.searchParams.get("state")).toBe(consent.state);
    const [id, secret] = callback.searchParams.get("code")!.split(".");
    const [, name, args] = api.rpc.mock.calls[0];
    expect(name).toBe("dev_cli_grant_open_runs");
    expect(args).toMatchObject({ p_grant_id: id, p_developer_id: developer, p_project_ref: config.projectRef, p_code_challenge: consent.code_challenge });
    expect(args.p_runs).toEqual([{ grant_id: id, run_id: runId, sealed_token: expect.any(String) }]);
    expect(args.p_code_hash).toBe(createHash("sha256").update(secret).digest("hex"));
    expect(JSON.stringify(args)).not.toContain(token);
    expect(JSON.stringify(args)).not.toContain("never-stored");

    api.rpc.mockResolvedValueOnce("not_allowed");
    const refused = await cliAuthorizePost(form({ ...consent, decision: "allow", run_ids: runId }));
    expect(new URL(refused.headers.get("location")!).searchParams.get("error")).toBe("not_allowed");
  });

  it("denies a non-allowlisted or mismatched session without creating a grant", async () => {
    api.cookieSession.mockResolvedValueOnce({ claims: { sub: "00000000-0000-4000-8000-000000000009", session_id: "x" } });
    const response = await cliAuthorizePost(form({ ...consent, decision: "allow", run_ids: runId }));
    expect(new URL(response.headers.get("location")!).searchParams.get("error")).toBe("access_denied");
    api.cookieSession.mockResolvedValueOnce({
      claims: { sub: developer, session_id: "a0000000-0000-4000-8000-000000000001" },
      db: { auth: { getSession: async () => ({ data: { session: { access_token: jwt("other"), expires_at: 9e9, user: { id: developer } } } }) } },
    });
    await cliAuthorizePost(form({ ...consent, decision: "allow", run_ids: runId }));
    expect(api.rpc).not.toHaveBeenCalled();
  });
});

describe("multi-academy consent", () => {
  it("accepts 1–20 distinct run IDs only", () => {
    expect(parseRunIds(`${runId},${runB}`)).toEqual([runId, runB]);
    for (const value of [null, "", `${runId},${runId}`, `${runId},nope`, `${runId},`, Array.from({ length: 21 }, (_, i) => `e0000000-0000-4000-8000-${String(i).padStart(12, "0")}`).join(",")]) {
      expect(parseRunIds(value)).toBeNull();
    }
  });

  it("opens one row per selected academy, each sealing the access token to its own row and run", async () => {
    const token = jwt("a0000000-0000-4000-8000-000000000001");
    api.cookieSession.mockResolvedValue({
      claims: { sub: developer, session_id: "a0000000-0000-4000-8000-000000000001" },
      db: { auth: { getSession: async () => ({ data: { session: { access_token: token, expires_at: Date.now() / 1000 + 3600, user: { id: developer } } } }) } },
    });
    api.bearerAuthority.mockResolvedValue({ userId: developer });
    api.rpc.mockResolvedValue("opened");
    const response = await cliAuthorizePost(form({ ...consent, decision: "allow", run_ids: `${runB},${runId}` }));
    const code = new URL(response.headers.get("location")!).searchParams.get("code")!;
    const args = api.rpc.mock.calls[0][2];
    expect(args.p_runs.map((row: { run_id: string }) => row.run_id)).toEqual([runB, runId]);
    expect(args.p_runs[0].grant_id).toBe(code.split(".")[0]);
    expect(args.p_runs[0].grant_id).not.toBe(args.p_runs[1].grant_id);
    for (const row of args.p_runs) {
      expect(open(config.key, row.sealed_token, { purpose: "cli-grant", projectRef: config.projectRef, runId: row.run_id, subject: row.grant_id })).toBe(token);
      expect(() => open(config.key, row.sealed_token, { purpose: "cli-grant", projectRef: config.projectRef, runId: row.run_id === runId ? runB : runId, subject: row.grant_id })).toThrow();
    }
  });

  it("refuses a malformed selection without opening a grant", async () => {
    for (const run_ids of [`${runId},${runId}`, "nope", ""]) {
      expect((await cliAuthorizePost(form({ ...consent, decision: "allow", run_ids }))).status).toBe(400);
    }
    expect((await cliAuthorizePost(form({ ...consent, decision: "allow", run_id: runId }))).status).toBe(400);
    expect(api.rpc).not.toHaveBeenCalled();
  });
});

describe("token and revocation", () => {
  const code = `${grantId}.${"x".repeat(43)}`;
  const verifier = "v".repeat(64);

  it("redeems a code with the PKCE challenge of the verifier and refuses browser requests", async () => {
    api.rpc.mockResolvedValueOnce({ run_id: runId, expires_at: "2026-12-10T12:00:00Z", runs: [
      { run_id: runId, academy_slug: "code", academy_name: "Code" }, { run_id: runB, academy_slug: "math", academy_name: "Math" }] });
    const response = await cliTokenPost(json("/api/development/cli/token", { code, code_verifier: verifier, redirect_uri: consent.redirect_uri }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.academies).toEqual([{ runId, slug: "code", name: "Code" }, { runId: runB, slug: "math", name: "Math" }]);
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
  const childId = "f0000000-0000-4000-8000-000000000002";
  const member = (access: string, overrides: Record<string, unknown> = {}) => {
    const row = { id: grantId, developer_id: developer, run_id: runId, session_id: session, academy_id: "c0000000-0000-4000-8000-000000000001", academy_slug: "code",
      academy_name: "Code", expires_at: "2026-12-10T12:00:00Z", ...overrides };
    return { ...row, sealed_token: seal(config.key, access, { purpose: "cli-grant", projectRef: config.projectRef, runId: row.run_id as string, subject: row.id as string }), ...overrides };
  };
  const second = (access: string) => member(access, { id: childId, run_id: runB, academy_id: "c0000000-0000-4000-8000-000000000002", academy_slug: "math", academy_name: "Math" });

  it("returns the developer's own authority for a live single-academy grant bound to its session", async () => {
    api.rpc.mockResolvedValueOnce([member(jwt(session))]);
    api.bearerAuthority.mockResolvedValueOnce({ userId: developer });
    const result = await authenticateCli(request());
    expect(result.ok && result.context.grant).toMatchObject({ id: grantId, runId, academySlug: "code", projectRef: config.projectRef });
    expect(result.ok && result.context.academies).toEqual([{ id: "c0000000-0000-4000-8000-000000000001", slug: "code", name: "Code", runId }]);
    expect(api.rpc).toHaveBeenCalledWith(config, "dev_cli_grant_members", expect.objectContaining({ p_grant_id: grantId, p_project_ref: config.projectRef }));
  });

  it("acts in the named academy of a multi-academy grant with that academy's own row", async () => {
    api.rpc.mockResolvedValue([member(jwt(session)), second(jwt(session))]);
    api.bearerAuthority.mockResolvedValue({ userId: developer });
    for (const academy of ["math", "c0000000-0000-4000-8000-000000000002", runB]) {
      const result = await authenticateCli(request(), academy);
      expect(result.ok && result.context.grant).toMatchObject({ id: childId, runId: runB, academyId: "c0000000-0000-4000-8000-000000000002", academySlug: "math" });
      expect(result.ok && result.context.academies.map((item) => item.slug)).toEqual(["code", "math"]);
    }
    const first = await authenticateCli(request(), "code");
    expect(first.ok && first.context.grant.id).toBe(grantId);
  });

  it("requires a choice among several academies and never falls back to another academy", async () => {
    api.rpc.mockResolvedValue([member(jwt(session)), second(jwt(session))]);
    expect(await authenticateCli(request())).toMatchObject({ ok: false, error: "academy_required", academies: [{ slug: "code" }, { slug: "math" }] });
    expect(await authenticateCli(request(), "other")).toMatchObject({ ok: false, error: "academy_unavailable" });
    expect(api.bearerAuthority).not.toHaveBeenCalled();
    // An academy that dropped out of the grant (no longer ready, another developer's) is not among the live rows.
    api.rpc.mockResolvedValue([member(jwt(session))]);
    expect(await authenticateCli(request(), "math")).toMatchObject({ ok: false, error: "academy_unavailable", academies: [{ slug: "code" }] });
  });

  it("refuses a row whose seal belongs to another row or run", async () => {
    const swapped = { ...second(jwt(session)), sealed_token: member(jwt(session)).sealed_token };
    api.rpc.mockResolvedValueOnce([member(jwt(session)), swapped]);
    api.bearerAuthority.mockResolvedValue({ userId: developer });
    expect(await authenticateCli(request(), "math")).toEqual({ ok: false, error: "unauthorized" });
  });

  it("refuses a dead grant, another session, another user, a tampered seal or a malformed token", async () => {
    api.rpc.mockResolvedValueOnce([]);
    expect(await authenticateCli(request())).toEqual({ ok: false, error: "unauthorized" });
    api.rpc.mockResolvedValueOnce(null);
    expect(await authenticateCli(request())).toEqual({ ok: false, error: "unauthorized" });
    api.rpc.mockResolvedValueOnce([member(jwt("b0000000-0000-4000-8000-000000000002"))]);
    api.bearerAuthority.mockResolvedValueOnce({ userId: developer });
    expect((await authenticateCli(request())).ok).toBe(false);
    api.rpc.mockResolvedValueOnce([member(jwt(session))]);
    api.bearerAuthority.mockResolvedValueOnce({ userId: "00000000-0000-4000-8000-000000000009" });
    expect((await authenticateCli(request())).ok).toBe(false);
    api.rpc.mockResolvedValueOnce([{ ...member(jwt(session)), run_id: runB }]);
    expect((await authenticateCli(request())).ok).toBe(false);
    const malformed = json("/api/development/cli/commands", {}, { Authorization: "Bearer nope" });
    api.rpc.mockClear();
    expect((await authenticateCli(malformed)).ok).toBe(false);
    expect(api.rpc).not.toHaveBeenCalled();
  });
});

describe("selectMember", () => {
  const rows = [{ run_id: "r1", academy_id: "a1", academy_slug: "code" }, { run_id: "r2", academy_id: "a2", academy_slug: "math" }];
  it("needs no name for one academy and an exact match among several", () => {
    expect(selectMember([rows[0]], undefined)).toBe(rows[0]);
    expect(selectMember(rows, undefined)).toBe("academy_required");
    expect(selectMember(rows, "a2")).toBe(rows[1]);
    expect(selectMember(rows, "mat")).toBe("academy_unavailable");
    expect(selectMember([rows[0]], "math")).toBe("academy_unavailable");
  });
});
