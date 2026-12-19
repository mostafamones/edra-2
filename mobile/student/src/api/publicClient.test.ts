import assert from "node:assert/strict";
import { test } from "node:test";

import { decodeInvitationPreview, invitationReference, previewInvitation } from "./invitationPreview.ts";
import { PublicApiClient, parseRetryAfter, read } from "./publicClient.ts";

type Sent = { url: string; init: RequestInit };

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });
}

function client(responder: (sent: Sent, attempt: number) => Response | Promise<Response>, options: { retryDelaysMs?: number[] } = {}) {
  const sent: Sent[] = [];
  const slept: number[] = [];
  const api = new PublicApiClient({
    origin: "https://learn.edra.example/",
    fetch: async (url, init) => {
      sent.push({ url, init });
      return responder({ url, init }, sent.length);
    },
    newId: () => "req-1",
    retryDelaysMs: options.retryDelaysMs ?? [10, 20],
    sleep: async (ms, signal) => {
      slept.push(ms);
      if (signal.aborted) throw new Error("aborted");
    },
  });
  return { api, sent, slept };
}

const asText = (value: unknown) => read.string(read.object(value).value);

test("public requests carry no credentials, omit cookies and refuse redirects", async () => {
  const { api, sent } = client(() => json(200, { value: "ok" }));
  const result = await api.post("api/v1/auth/recovery/verification", { phone: "+201001234567", code: "123456" }, { decode: asText });
  assert.deepEqual(result, { ok: true, value: "ok" });
  const [{ url, init }] = sent;
  assert.equal(url, "https://learn.edra.example/api/v1/auth/recovery/verification");
  assert.equal(init.method, "POST");
  assert.equal(init.credentials, "omit");
  assert.equal(init.redirect, "error");
  const headers = init.headers as Record<string, string>;
  assert.equal(Object.keys(headers).some((name) => name.toLowerCase() === "authorization" || name.toLowerCase() === "cookie"), false);
  assert.equal(headers["Content-Type"], "application/json");
  assert.equal(headers["X-Request-Id"], "req-1");
  assert.equal(init.body, JSON.stringify({ phone: "+201001234567", code: "123456" }));
});

test("a followed redirect or a 3xx is never trusted and leaves the outcome unknown", async () => {
  const redirected = client(() => {
    const response = json(200, { value: "elsewhere" });
    Object.defineProperty(response, "redirected", { value: true });
    Object.defineProperty(response, "url", { value: "https://evil.example/collect" });
    return response;
  });
  assert.deepEqual(await redirected.api.post("api/v1/x", {}, { decode: asText }), { ok: false, failure: { kind: "network", outcomeUnknown: true } });

  const moved = client(() => new Response("", { status: 307, headers: { Location: "https://evil.example/" } }));
  assert.deepEqual(await moved.api.post("api/v1/x", {}, { decode: asText }), { ok: false, failure: { kind: "network", outcomeUnknown: true } });
});

test("error envelopes become coded failures with Retry-After; nothing echoes the request", async () => {
  const { api } = client(() =>
    json(429, { error: { code: "THROTTLED", message: "Too many requests.", request_id: "r" } }, { "Retry-After": "15" }),
  );
  const result = await api.post("api/v1/x", { password: "secret-password" }, { decode: asText });
  assert.deepEqual(result, { ok: false, failure: { kind: "rejected", status: 429, code: "THROTTLED", retryAfter: 15, details: null } });
  assert.ok(!JSON.stringify(result).includes("secret-password"));
  assert.equal(parseRetryAfter("Tue, 15 Dec 2026 10:01:00 GMT", Date.parse("2026-12-15T10:00:00Z")), 60);
  assert.equal(parseRetryAfter("soon", 0), null);
});

test("idempotent requests retry lost responses and 502–504; others are sent once", async () => {
  const flaky = client((_, attempt) => {
    if (attempt === 1) throw new TypeError("Network request failed");
    if (attempt === 2) return json(503, { error: { code: "SERVICE_UNAVAILABLE", message: "x", request_id: "r" } });
    return json(200, { value: "third" });
  });
  assert.deepEqual(await flaky.api.post("api/v1/x", {}, { decode: asText, retry: "idempotent" }), { ok: true, value: "third" });
  assert.equal(flaky.sent.length, 3);
  assert.deepEqual(flaky.slept, [10, 20]);

  const once = client(() => {
    throw new TypeError("Network request failed");
  });
  assert.deepEqual(await once.api.post("api/v1/x", {}, { decode: asText }), { ok: false, failure: { kind: "network", outcomeUnknown: true } });
  assert.equal(once.sent.length, 1);

  const throttled = client(() => json(429, { error: { code: "THROTTLED", message: "x", request_id: "r" } }, { "Retry-After": "3600" }));
  const result = await throttled.api.post("api/v1/x", {}, { decode: asText, retry: "idempotent" });
  assert.equal(throttled.sent.length, 1);
  assert.equal(!result.ok && result.failure.kind === "rejected" && result.failure.retryAfter, 3600);
});

test("cancellation stops retries and in-flight requests", async () => {
  const controller = new AbortController();
  const { api, sent } = client(() => {
    controller.abort();
    throw new DOMException("Aborted", "AbortError");
  });
  const result = await api.post("api/v1/x", {}, { decode: asText, retry: "idempotent", signal: controller.signal });
  assert.deepEqual(result, { ok: false, failure: { kind: "cancelled", outcomeUnknown: true } });
  assert.equal(sent.length, 1);

  const before = new AbortController();
  before.abort();
  const idle = client(() => json(200, { value: "x" }));
  assert.deepEqual(await idle.api.post("api/v1/x", {}, { decode: asText, signal: before.signal }), {
    ok: false,
    failure: { kind: "cancelled", outcomeUnknown: false },
  });
  assert.equal(idle.sent.length, 0);
});

test("an invalid 2xx body is unreadable, and paths cannot leave the origin", async () => {
  const { api } = client(() => json(200, { value: 42 }));
  assert.deepEqual(await api.post("api/v1/x", {}, { decode: asText }), { ok: false, failure: { kind: "unreadable", outcomeUnknown: true } });
  for (const path of ["/api", "https://evil.example/x", "api/../x", "api/%2e%2e/x", "api?x=1"]) {
    await assert.rejects(api.post(path, {}, { decode: asText }), path);
  }
});

test("the signed-out invitation preview is public, validated and maps the API's kinds", async () => {
  const token = "A".repeat(43);
  const { api, sent } = client(() =>
    json(200, {
      kind: "invite",
      academy: { name: "Nile Academy", icon: "physics--atom", banner_artwork: "physics--orbit", banner_color: null },
      year: { start_year: 2026 },
    }),
  );
  const result = await previewInvitation(api, { kind: "student", token });
  assert.deepEqual(result, {
    ok: true,
    value: { kind: "invite", academy: { name: "Nile Academy", icon: "physics--atom", bannerArtwork: "physics--orbit", bannerColor: null }, startYear: 2026 },
  });
  assert.equal(sent[0]!.url, "https://learn.edra.example/api/v1/student/invitations/preview");
  assert.equal(sent[0]!.init.body, JSON.stringify({ kind: "invite", token }));
  assert.deepEqual(invitationReference({ kind: "booking", token }), { kind: "booking", token });
  assert.equal(decodeInvitationPreview({ kind: "booking", academy: { name: "A" }, year: null }).startYear, null);
  assert.throws(() => decodeInvitationPreview({ kind: "other", academy: { name: "A" }, year: null }));

  const invalid = client(() => json(404, { error: { code: "INVITATION_INVALID", message: "x", request_id: "r" } }));
  assert.deepEqual(await previewInvitation(invalid.api, { kind: "booking", token }), { ok: false, error: "invalid" });
});
