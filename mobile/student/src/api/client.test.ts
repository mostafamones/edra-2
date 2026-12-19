import assert from "node:assert/strict";
import { test } from "node:test";

import { AuthFailure } from "../auth/authority.ts";
import { AccountScope } from "../core/scope.ts";
import { ApiClient, ApiError, apiPath, UNCODED_ERROR, type Fetch } from "./client.ts";

type Call = { url: string; init: RequestInit };

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(body === undefined ? "" : JSON.stringify(body), { status, headers });
}

function harness(responses: (Response | Error | ((init: RequestInit) => Promise<Response>))[], tokens = ["t1", "t2", "t3"]) {
  const calls: Call[] = [];
  const tokenCalls: boolean[] = [];
  let id = 0;
  const unauthenticated: AccountScope[] = [];
  const fetch: Fetch = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error("unexpected fetch");
    if (next instanceof Error) throw next;
    if (typeof next === "function") return next(init);
    return next;
  };
  const client = new ApiClient({
    origin: "https://api.example.com/",
    auth: {
      accessToken: async (force) => {
        tokenCalls.push(force);
        return force ? tokens[1]! : tokens[0]!;
      },
    },
    fetch,
    newId: () => `id-${++id}`,
    onUnauthenticated: (scope) => unauthenticated.push(scope),
    timeoutMs: 1_000,
  });
  return { client, calls, tokenCalls, unauthenticated };
}

const header = (call: Call, name: string) => (call.init.headers as Record<string, string>)[name];

test("sends a bearer GET without cookies and decodes the body", async () => {
  const { client, calls } = harness([json(200, { ok: true })]);
  const scope = new AccountScope("u1");
  const result = await client.get<{ ok: boolean }>("api/v1/me", { scope, query: { a: "x y", skip: undefined } });
  assert.deepEqual(result, { ok: true });
  assert.equal(calls[0]!.url, "https://api.example.com/api/v1/me?a=x%20y");
  assert.equal(calls[0]!.init.credentials, "omit");
  assert.equal(calls[0]!.init.redirect, "error");
  assert.equal(header(calls[0]!, "Authorization"), "Bearer t1");
  assert.equal(header(calls[0]!, "X-Request-Id"), "id-1");
  assert.equal(header(calls[0]!, "Content-Type"), undefined);
});

test("one forced refresh after a 401 reuses method, body and idempotency key", async () => {
  const { client, calls, tokenCalls } = harness([json(401, { error: { message: "expired" } }), json(201, { id: 1 })]);
  const scope = new AccountScope("u1");
  const key = client.newIdempotencyKey();
  await client.post("api/v1/things", { a: 1 }, key, { scope });
  assert.deepEqual(tokenCalls, [false, true]);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.init.method, "POST");
    assert.equal(call.init.body, '{"a":1}');
    assert.equal(header(call, "Idempotency-Key"), key);
  }
  assert.equal(header(calls[1]!, "Authorization"), "Bearer t2");
  assert.notEqual(header(calls[0]!, "X-Request-Id"), header(calls[1]!, "X-Request-Id"));
});

test("a second 401 is definitive and reports the owning scope once", async () => {
  const { client, unauthenticated } = harness([json(401, {}), json(401, {})]);
  const scope = new AccountScope("u1");
  await assert.rejects(client.get("x", { scope }), (e: ApiError) => e.kind === "unauthenticated");
  assert.deepEqual(unauthenticated, [scope]);
});

test("a rejected session never sends a request", async () => {
  const unauthenticated: AccountScope[] = [];
  let fetched = false;
  const client = new ApiClient({
    origin: "https://api.example.com",
    auth: { accessToken: async () => Promise.reject(new AuthFailure("signedOut")) },
    fetch: async () => {
      fetched = true;
      return json(200, {});
    },
    newId: () => "id",
    onUnauthenticated: (s) => unauthenticated.push(s),
  });
  const scope = new AccountScope("u1");
  await assert.rejects(client.get("x", { scope }), (e: ApiError) => e.kind === "unauthenticated");
  assert.equal(fetched, false);
  assert.equal(unauthenticated.length, 1);
});

test("an unreachable auth service is a network error and keeps the session", async () => {
  const unauthenticated: AccountScope[] = [];
  const client = new ApiClient({
    origin: "https://api.example.com",
    auth: { accessToken: async () => Promise.reject(new AuthFailure("unavailable")) },
    fetch: async () => json(200, {}),
    newId: () => "id",
    onUnauthenticated: (s) => unauthenticated.push(s),
  });
  await assert.rejects(client.get("x", { scope: new AccountScope("u1") }), (e: ApiError) => e.kind === "network");
  assert.equal(unauthenticated.length, 0);
});

test("concurrent 401s share one forced refresh", async () => {
  let refreshes = 0;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const responses = [json(401, {}), json(401, {}), json(200, { n: 1 }), json(200, { n: 2 })];
  const client = new ApiClient({
    origin: "https://api.example.com",
    auth: {
      accessToken: async (force) => {
        if (!force) return "old";
        refreshes += 1;
        await gate;
        return "new";
      },
    },
    fetch: async () => responses.shift()!,
    newId: () => "id",
  });
  const scope = new AccountScope("u1");
  const both = Promise.all([client.get("a", { scope }), client.get("b", { scope })]);
  await new Promise((r) => setTimeout(r, 10));
  release();
  await both;
  assert.equal(refreshes, 1);
});

test("error envelopes become typed failures", async () => {
  const { client } = harness([
    json(409, { error: { message: "Conflict", code: "REVISION_CONFLICT", request_id: "r1", details: { rev: 3 } } }, { "Retry-After": "5" }),
    new Response("<html>bad gateway</html>", { status: 502 }),
    json(403, { error: { message: "No", code: "FORBIDDEN" } }),
  ]);
  const scope = new AccountScope("u1");
  await assert.rejects(client.get("a", { scope }), (e: ApiError) => {
    assert.equal(e.kind, "rejected");
    assert.deepEqual(e.failure, { status: 409, code: "REVISION_CONFLICT", message: "Conflict", requestId: "r1", retryAfter: 5, details: { rev: 3 } });
    return true;
  });
  await assert.rejects(client.get("a", { scope }), (e: ApiError) => e.kind === "rejected" && e.failure?.code === UNCODED_ERROR && e.failure.status === 502);
  await assert.rejects(client.get("a", { scope }), (e: ApiError) => e.kind === "forbidden" && e.failure?.code === "FORBIDDEN");
});

test("a lost response to a mutation has an unknown outcome; a read does not", async () => {
  const { client } = harness([new TypeError("Network request failed"), new TypeError("Network request failed")]);
  const scope = new AccountScope("u1");
  await assert.rejects(
    client.post("a", {}, client.newIdempotencyKey(), { scope }),
    (e: ApiError) => e.kind === "network" && e.outcomeUnknown,
  );
  await assert.rejects(client.get("a", { scope }), (e: ApiError) => e.kind === "network" && !e.outcomeUnknown);
});

test("an unreadable 2xx is distinct from a rejection", async () => {
  const { client } = harness([new Response("not json", { status: 200 })]);
  await assert.rejects(
    client.patch("a", {}, client.newIdempotencyKey(), { scope: new AccountScope("u1") }),
    (e: ApiError) => e.kind === "unreadable" && e.outcomeUnknown,
  );
});

test("decode failures are unreadable and 204 returns undefined", async () => {
  const { client } = harness([json(200, { a: 1 }), new Response(null, { status: 204 })]);
  const scope = new AccountScope("u1");
  await assert.rejects(
    client.get("a", { scope, decode: () => { throw new Error("shape"); } }),
    (e: ApiError) => e.kind === "unreadable" && !e.outcomeUnknown,
  );
  assert.equal(await client.delete("a", client.newIdempotencyKey(), { scope }), undefined);
});

test("caller cancellation aborts the request", async () => {
  const pending = (init: RequestInit) =>
    new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))));
  const { client } = harness([pending]);
  const controller = new AbortController();
  const request = client.get("a", { scope: new AccountScope("u1"), signal: controller.signal });
  setTimeout(() => controller.abort(), 5);
  await assert.rejects(request, (e: ApiError) => e.kind === "cancelled");
});

test("ending the account scope cancels its requests and drops late responses", async () => {
  let resolve!: (r: Response) => void;
  const late = () => new Promise<Response>((r) => (resolve = r));
  const { client, unauthenticated } = harness([late]);
  const scope = new AccountScope("u1");
  const request = client.get("a", { scope });
  await new Promise((r) => setTimeout(r, 5));
  scope.end();
  resolve(json(200, { secret: "other account" }));
  await assert.rejects(request, (e: ApiError) => e.kind === "cancelled");
  assert.equal(unauthenticated.length, 0);
});

test("an ended scope never sends its token", async () => {
  const { client, calls } = harness([json(200, {})]);
  const scope = new AccountScope("u1");
  scope.end();
  await assert.rejects(client.get("a", { scope }), (e: ApiError) => e.kind === "cancelled");
  assert.equal(calls.length, 0);
});

test("timeouts are network errors, not cancellations", async () => {
  const hang = (init: RequestInit) =>
    new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))));
  const client = new ApiClient({
    origin: "https://api.example.com",
    auth: { accessToken: async () => "t" },
    fetch: async (_url, init) => hang(init),
    newId: () => "id",
    timeoutMs: 10,
  });
  await assert.rejects(client.get("a", { scope: new AccountScope("u1") }), (e: ApiError) => e.kind === "network");
});

test("paths cannot leave the configured origin", async () => {
  const { client, calls } = harness([]);
  const scope = new AccountScope("u1");
  for (const path of ["https://evil.example/x", "//evil.example/x", "/api/v1", "api/../x", "api/%2e%2e/x", "api/v1?x=1", "a b"]) {
    await assert.rejects(client.get(path, { scope }), (e: ApiError) => e.kind === "rejected", path);
  }
  assert.equal(calls.length, 0);
  assert.equal(apiPath("api", "v1", "items", "a/b?c"), "api/v1/items/a%2Fb%3Fc");
  assert.throws(() => apiPath("api", ".."));
  assert.throws(() => apiPath("api", ""));
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((r) => setTimeout(r, 5));

/** A client whose forced refreshes are released manually, in call order. */
function refreshHarness() {
  const refreshes: ReturnType<typeof deferred<string>>[] = [];
  const calls: Call[] = [];
  const unauthenticated: AccountScope[] = [];
  const replies: ((init: RequestInit) => Response)[] = [];
  const client = new ApiClient({
    origin: "https://api.example.com",
    auth: {
      accessToken: (force) => {
        if (!force) return Promise.resolve("stale");
        const refresh = deferred<string>();
        refreshes.push(refresh);
        return refresh.promise;
      },
    },
    fetch: async (url, init) => {
      calls.push({ url, init });
      const reply = replies.shift();
      return reply ? reply(init) : json(401, {});
    },
    newId: () => "id",
    onUnauthenticated: (scope) => unauthenticated.push(scope),
  });
  return { client, refreshes, calls, unauthenticated, replies };
}

test("a refresh started for an ended scope is never reused by the next account", async () => {
  const { client, refreshes, calls, unauthenticated, replies } = refreshHarness();
  const first = new AccountScope("u1");
  const oldRequest = client.get("a", { scope: first });
  await tick();
  assert.equal(refreshes.length, 1);
  first.end();
  await assert.rejects(oldRequest, (e: ApiError) => e.kind === "cancelled");

  const second = new AccountScope("u2");
  replies.push(() => json(401, {}), () => json(200, { ok: true }));
  const newRequest = client.get("b", { scope: second });
  await tick();
  assert.equal(refreshes.length, 2, "the new account starts its own refresh");
  refreshes[0]!.resolve("token-for-u1");
  await tick();
  refreshes[1]!.resolve("token-for-u2");
  assert.deepEqual(await newRequest, { ok: true });
  const bearers = calls.map((call) => header(call, "Authorization"));
  assert.ok(!bearers.includes("Bearer token-for-u1"), "the old refresh's token is never sent");
  assert.equal(bearers.at(-1), "Bearer token-for-u2");
  assert.deepEqual(unauthenticated, []);
});

test("an old scope's rejected refresh cannot sign out the next account", async () => {
  const { client, refreshes, unauthenticated, replies } = refreshHarness();
  const first = new AccountScope("u1");
  const oldRequest = client.get("a", { scope: first });
  const oldResult = assert.rejects(oldRequest, (e: ApiError) => e.kind === "cancelled");
  await tick();
  first.end();
  const second = new AccountScope("u2");
  replies.push(() => json(401, {}), () => json(200, { ok: 2 }));
  const newRequest = client.get("b", { scope: second });
  await tick();
  refreshes[0]!.reject(new AuthFailure("signedOut"));
  await oldResult;
  refreshes[1]!.resolve("fresh");
  assert.deepEqual(await newRequest, { ok: 2 });
  assert.deepEqual(unauthenticated, []);
});

test("a settled refresh frees the slot so the same scope can refresh again later", async () => {
  const { client, refreshes, replies } = refreshHarness();
  const scope = new AccountScope("u1");
  replies.push(() => json(401, {}), () => json(200, { n: 1 }));
  const first = client.get("a", { scope });
  await tick();
  refreshes[0]!.resolve("one");
  assert.deepEqual(await first, { n: 1 });
  replies.push(() => json(401, {}), () => json(200, { n: 2 }));
  const second = client.get("a", { scope });
  await tick();
  assert.equal(refreshes.length, 2);
  refreshes[1]!.resolve("two");
  assert.deepEqual(await second, { n: 2 });
});
