import { createSign, generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start/server-only", () => ({}));

import { resetCloudflareAccessCache, verifyCloudflareAccessRequest } from "./access.server";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };

function signJwt(payload: Record<string, unknown>, headerOverride: Record<string, unknown> = {}) {
  const b64u = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const header = b64u({ alg: "RS256", typ: "JWT", kid: "k1", ...headerOverride });
  const body = b64u(payload);
  const sig = createSign("RSA-SHA256").update(`${header}.${body}`).sign(privateKey, "base64url");
  return `${header}.${body}.${sig}`;
}

afterEach(() => { resetCloudflareAccessCache(); });

describe("Cloudflare Access verification", () => {
  const baseEnv = {
    NODE_ENV: "production",
    CF_ACCESS_TEAM_DOMAIN: "edra.cloudflareaccess.com",
    CF_ACCESS_AUD: "aud-123",
  } as NodeJS.ProcessEnv;
  const mockFetch = vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }));

  it("allows unconfigured local development when not required", async () => {
    const res = await verifyCloudflareAccessRequest(new Request("http://admin.edra.localhost:3000/"), {
      env: { NODE_ENV: "development" } as NodeJS.ProcessEnv,
    });
    expect(res).toEqual({ ok: true, enforced: false, identity: null });
  });

  it("fails closed in production when configuration is missing", async () => {
    const res = await verifyCloudflareAccessRequest(new Request("https://admin.edra.example/"), {
      env: { NODE_ENV: "production" } as NodeJS.ProcessEnv,
    });
    expect(res).toEqual({ ok: false, status: 503, reason: "misconfigured" });
  });

  it("rejects missing, expired, wrong-aud, wrong-iss, and forged assertions", async () => {
    const now = 1_700_000_000;
    const missing = await verifyCloudflareAccessRequest(new Request("https://admin.edra.example/"), { env: baseEnv, fetch: mockFetch, nowSeconds: now });
    expect(missing).toEqual({ ok: false, status: 403, reason: "missing_assertion" });

    const expired = signJwt({ iss: "https://edra.cloudflareaccess.com", aud: ["aud-123"], sub: "u1", exp: now - 1 });
    expect(await verifyCloudflareAccessRequest(new Request("https://admin.edra.example/", { headers: { "cf-access-jwt-assertion": expired } }), { env: baseEnv, fetch: mockFetch, nowSeconds: now })).toEqual({ ok: false, status: 403, reason: "invalid_assertion" });

    const wrongAud = signJwt({ iss: "https://edra.cloudflareaccess.com", aud: ["other-aud"], sub: "u1", exp: now + 60 });
    expect(await verifyCloudflareAccessRequest(new Request("https://admin.edra.example/", { headers: { "cf-access-jwt-assertion": wrongAud } }), { env: baseEnv, fetch: mockFetch, nowSeconds: now })).toEqual({ ok: false, status: 403, reason: "invalid_assertion" });

    const wrongIss = signJwt({ iss: "https://evil.cloudflareaccess.com", aud: ["aud-123"], sub: "u1", exp: now + 60 });
    expect(await verifyCloudflareAccessRequest(new Request("https://admin.edra.example/", { headers: { "cf-access-jwt-assertion": wrongIss } }), { env: baseEnv, fetch: mockFetch, nowSeconds: now })).toEqual({ ok: false, status: 403, reason: "invalid_assertion" });

    const valid = signJwt({ iss: "https://edra.cloudflareaccess.com", aud: ["aud-123"], sub: "u1", email: "dev@edra.test", exp: now + 60 });
    const tampered = valid.slice(0, -4) + "AAAA";
    expect(await verifyCloudflareAccessRequest(new Request("https://admin.edra.example/", { headers: { "cf-access-jwt-assertion": tampered } }), { env: baseEnv, fetch: mockFetch, nowSeconds: now })).toEqual({ ok: false, status: 403, reason: "invalid_assertion" });
  });

  it("accepts a valid Cloudflare Access JWT and caches JWKS", async () => {
    mockFetch.mockClear();
    const now = 1_700_000_000;
    const valid = signJwt({ iss: "https://edra.cloudflareaccess.com", aud: ["aud-123"], sub: "cf-sub-1", email: "pm@edra.test", exp: now + 60 });
    const res1 = await verifyCloudflareAccessRequest(new Request("https://admin.edra.example/", { headers: { "cf-access-jwt-assertion": valid } }), { env: baseEnv, fetch: mockFetch, nowSeconds: now });
    const res2 = await verifyCloudflareAccessRequest(new Request("https://admin.edra.example/", { headers: { "cf-access-jwt-assertion": valid } }), { env: baseEnv, fetch: mockFetch, nowSeconds: now });
    expect(res1).toEqual({ ok: true, enforced: true, identity: { sub: "cf-sub-1", email: "pm@edra.test" } });
    expect(res2).toEqual(res1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
