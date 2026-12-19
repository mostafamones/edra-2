import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { ApiClient } from "./client.ts";
import { ApiSetupService } from "./studentSetup.ts";

const ORIGIN = "https://learn.edra.example";
const ID = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789ab";
const LINK = "https://wa.me/201000000000?text=EDRA-P-ABCDEFGHJKLM";

type Recorded = { method: string; path: string; body: unknown; headers: Record<string, string> };
type Reply = Response | "lost";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const failure = (status: number, code: string, extra: { details?: unknown; retryAfter?: number } = {}) =>
  json(
    status,
    { error: { code, message: "Server message", request_id: "req", ...(extra.details ? { details: extra.details } : {}) } },
    extra.retryAfter ? { "Retry-After": String(extra.retryAfter) } : {},
  );

const LEVELS = [
  { id: "preparatory-1", stage: "preparatory", label: "First Preparatory" },
  { id: "preparatory-2", stage: "preparatory", label: "Second Preparatory" },
  { id: "preparatory-3", stage: "preparatory", label: "Third Preparatory" },
  { id: "secondary-1", stage: "secondary", label: "First Secondary" },
  { id: "secondary-2", stage: "secondary", label: "Second Secondary" },
  { id: "secondary-3", stage: "secondary", label: "Third Secondary" },
];

const setupBody = (overrides: Record<string, unknown> = {}) => ({
  next_step: "parent",
  parent: { phone: null, verified: false },
  level_id: null,
  connected_academy_count: 0,
  parent_methods: ["whatsapp_link", "code"],
  parent_link: { status: "none" },
  levels: LEVELS,
  ...overrides,
});

/** A token whose payload carries `phone` (Supabase stores it without `+`). */
const token = (claims: Record<string, unknown>) =>
  `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;

/** A scripted Edra API keyed by `METHOD path`; each route answers from its queue (the last reply repeats). */
function harness(routes: Record<string, Reply[]>, options: { accessToken?: string; unauthenticated?: AccountScope[] } = {}) {
  const requests: Recorded[] = [];
  let ids = 0;
  const api = new ApiClient({
    origin: ORIGIN,
    auth: { accessToken: async () => options.accessToken ?? "bearer-token" },
    newId: () => `id-${++ids}`,
    onUnauthenticated: (scope) => options.unauthenticated?.push(scope),
    fetch: async (url, init) => {
      const path = url.replace(`${ORIGIN}/`, "");
      const key = `${init.method} ${path}`;
      requests.push({
        method: init.method!,
        path,
        body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
        headers: init.headers as Record<string, string>,
      });
      const queue = routes[key];
      if (!queue?.length) throw new Error(`unexpected ${key}`);
      const reply = queue.length > 1 ? queue.shift()! : queue[0]!;
      if (reply === "lost") throw new TypeError("Network request failed");
      return reply.clone();
    },
  });
  const service = new ApiSetupService({ api, accessToken: async () => options.accessToken ?? "bearer-token" });
  return { service, requests, scope: new AccountScope("user-1") };
}

test("reads setup status with the bearer and no cookies, and decodes every field", async () => {
  const body = setupBody({
    next_step: "level",
    parent: { phone: "+201112223334", verified: true },
    parent_link: { status: "verified", id: ID, phone: "+201112223334", expires_at: "2026-12-15T10:10:00Z", retry_at: "2026-12-15T10:00:30Z" },
  });
  const { service, requests, scope } = harness({ "GET api/v1/student/setup": [json(200, body)] });
  const result = await service.readSetup({ scope });
  assert.ok(result.ok);
  assert.deepEqual(result.value, {
    nextStep: "level",
    parent: { phone: "+201112223334", verified: true },
    levelId: null,
    connectedAcademyCount: 0,
    parentMethods: ["whatsapp_link", "code"],
    parentLink: { status: "verified", id: ID, phone: "+201112223334", expiresAt: "2026-12-15T10:10:00Z", retryAt: "2026-12-15T10:00:30Z" },
    levels: LEVELS,
  });
  assert.equal(requests[0]!.headers.Authorization, "Bearer bearer-token");
  assert.equal(requests[0]!.headers.Cookie, undefined);
});

test("setup status accepts a null parent link and rejects unknown steps, levels and methods", async () => {
  const ok = harness({ "GET api/v1/student/setup": [json(200, setupBody({ parent_link: null, next_step: "done", level_id: "secondary-2", connected_academy_count: 2 }))] });
  const read = await ok.service.readSetup({ scope: ok.scope });
  assert.ok(read.ok);
  assert.equal(read.value.parentLink, null);
  assert.equal(read.value.levelId, "secondary-2");

  for (const bad of [{ next_step: "home" }, { level_id: "secondary-4" }, { parent_methods: ["sms"] }, { connected_academy_count: -1 }]) {
    const { service, scope } = harness({ "GET api/v1/student/setup": [json(200, setupBody(bad))] });
    assert.deepEqual(await service.readSetup({ scope }), { ok: false, error: "unavailable" });
  }
});

test("account errors map by code: staff account, expired session, unavailable service, lost answer", async () => {
  const cases: Array<[Reply[], string]> = [
    [[failure(403, "STUDENT_ACCOUNT_REQUIRED")], "student_required"],
    [[failure(503, "SERVICE_UNAVAILABLE")], "unavailable"],
    [["lost"], "network"],
  ];
  for (const [replies, error] of cases) {
    const { service, scope } = harness({ "GET api/v1/student/setup": replies });
    assert.deepEqual(await service.readSetup({ scope }), { ok: false, error });
  }
  const signedOut: AccountScope[] = [];
  const { service, scope, requests } = harness({ "GET api/v1/student/setup": [failure(401, "UNAUTHENTICATED")] }, { unauthenticated: signedOut });
  assert.deepEqual(await service.readSetup({ scope }), { ok: false, error: "unauthenticated" });
  assert.equal(requests.length, 2, "one forced refresh and retry");
  assert.deepEqual(signedOut, [scope]);
});

test("an ended account scope cancels the request and its answer is ignored", async () => {
  const { service, scope } = harness({ "GET api/v1/student/setup": [json(200, setupBody())] });
  scope.end();
  assert.deepEqual(await service.readSetup({ scope }), { ok: false, error: "cancelled" });
});

test("opening a parent link posts the phone and accepts only a wa.me link", async () => {
  const opened = { id: ID, phone: "+201112223334", link: LINK, expires_at: "2026-12-15T10:10:00Z", retry_at: "2026-12-15T10:00:30Z" };
  const { service, requests, scope } = harness({ "POST api/v1/student/setup/parent-verifications": [json(201, opened)] });
  const result = await service.openParentLink("+201112223334", { scope });
  assert.deepEqual(result, {
    ok: true,
    value: { id: ID, phone: "+201112223334", link: LINK, expiresAt: "2026-12-15T10:10:00Z", retryAt: "2026-12-15T10:00:30Z" },
  });
  assert.deepEqual(requests[0]!.body, { phone: "+201112223334" });

  const foreign = harness({ "POST api/v1/student/setup/parent-verifications": [json(201, { ...opened, link: "https://evil.example/x" })] });
  assert.deepEqual(await foreign.service.openParentLink("+201112223334", { scope: foreign.scope }), { ok: false, error: "unavailable" });
});

test("parent link refusals map by code and Retry-After", async () => {
  const cases: Array<[Response, object]> = [
    [failure(409, "PARENT_LINK_UNAVAILABLE"), { error: "link_unavailable" }],
    [failure(422, "SAME_PHONE"), { error: "same_phone" }],
    [failure(400, "INVALID_REQUEST"), { error: "invalid_phone" }],
    [failure(409, "SETUP_COMPLETE"), { error: "setup_complete" }],
    [failure(403, "ACCOUNT_PHONE_UNVERIFIED"), { error: "phone_unverified" }],
    [failure(429, "THROTTLED", { retryAfter: 30 }), { error: "cooldown", retryAfter: 30 }],
    [failure(429, "THROTTLED", { retryAfter: 3600 }), { error: "rate_limited", retryAfter: 3600 }],
  ];
  for (const [reply, expected] of cases) {
    const { service, scope } = harness({ "POST api/v1/student/setup/parent-verifications": [reply] });
    assert.deepEqual(await service.openParentLink("+201112223334", { scope }), { ok: false, ...expected });
  }
});

test("a lost link answer is not repeated automatically (a new link supersedes the first)", async () => {
  const { service, requests, scope } = harness({ "POST api/v1/student/setup/parent-verifications": ["lost"] });
  assert.deepEqual(await service.openParentLink("+201112223334", { scope }), { ok: false, error: "network" });
  assert.equal(requests.length, 1);
});

test("link status, withdrawal and their decoding", async () => {
  const pending = { status: "pending", id: ID, phone: "+201112223334", expires_at: "2026-12-15T10:10:00Z", retry_at: "2026-12-15T10:00:30Z" };
  const { service, requests, scope } = harness({
    "GET api/v1/student/setup/parent-verifications/current": [json(200, pending), json(200, { status: "none" })],
    [`DELETE api/v1/student/setup/parent-verifications/${ID}`]: [json(200, { withdrawn: true })],
  });
  const first = await service.readParentLink({ scope });
  assert.ok(first.ok && first.value.status === "pending" && first.value.id === ID);
  assert.deepEqual(await service.readParentLink({ scope }), { ok: true, value: { status: "none" } });
  assert.deepEqual(await service.withdrawParentLink(ID, { scope }), { ok: true, value: true });
  assert.equal(requests.at(-1)!.method, "DELETE");
  assert.equal(requests.at(-1)!.body, undefined);
  assert.deepEqual(await service.withdrawParentLink("../../me", { scope }), { ok: false, error: "unavailable" });
  assert.equal(requests.length, 3, "a substituted id is never sent");
});

test("parent codes: send, restore, verify and cancel", async () => {
  const challenge = { id: ID, phone: "+201112223334", expires_at: "2026-12-15T10:10:00Z", retry_at: "2026-12-15T10:01:00Z" };
  const { service, requests, scope } = harness({
    "POST api/v1/student/setup/parent-codes": [json(201, challenge)],
    "GET api/v1/student/setup/parent-codes/current": [json(200, { challenge, retry_at: challenge.retry_at }), json(200, { challenge: null, retry_at: null })],
    [`POST api/v1/student/setup/parent-codes/${ID}/verification`]: [json(200, { verified: true })],
    [`DELETE api/v1/student/setup/parent-codes/${ID}`]: [json(200, { invalidated: true })],
  });
  const sent = await service.sendParentCode("+201112223334", { scope });
  assert.deepEqual(sent, { ok: true, value: { id: ID, phone: "+201112223334", expiresAt: challenge.expires_at, retryAt: challenge.retry_at } });
  assert.deepEqual(requests[0]!.body, { phone: "+201112223334" });
  const restored = await service.readParentCode({ scope });
  assert.ok(restored.ok && restored.value.challenge?.id === ID && restored.value.retryAt === challenge.retry_at);
  assert.deepEqual(await service.readParentCode({ scope }), { ok: true, value: { challenge: null, retryAt: null } });
  assert.deepEqual(await service.verifyParentCode(ID, "123456", { scope }), { ok: true, value: null });
  assert.deepEqual(requests.at(-1)!.body, { code: "123456" });
  assert.deepEqual(await service.cancelParentCode(ID, { scope }), { ok: true, value: null });
});

test("parent code refusals distinguish an incorrect code from an ended one, and delivery failures", async () => {
  const verify: Array<[Response, string]> = [
    [failure(422, "INVALID_CODE", { details: { reason: "incorrect" } }), "incorrect_code"],
    [failure(422, "INVALID_CODE", { details: { reason: "expired" } }), "code_ended"],
    [failure(422, "INVALID_CODE", { details: { reason: "locked" } }), "code_ended"],
    [failure(422, "INVALID_CODE", { details: { reason: "used" } }), "code_ended"],
    [failure(409, "SETUP_COMPLETE"), "setup_complete"],
  ];
  for (const [reply, error] of verify) {
    const { service, scope } = harness({ [`POST api/v1/student/setup/parent-codes/${ID}/verification`]: [reply] });
    assert.deepEqual(await service.verifyParentCode(ID, "123456", { scope }), { ok: false, error });
  }
  const send: Array<[Response, object]> = [
    [failure(400, "INVALID_REQUEST"), { error: "invalid_phone" }],
    [failure(502, "DELIVERY_FAILED"), { error: "delivery_failed" }],
    [failure(422, "UNSUPPORTED_RECIPIENT"), { error: "unsupported_recipient" }],
    [failure(422, "SAME_PHONE"), { error: "same_phone" }],
    [failure(429, "THROTTLED", { retryAfter: 60 }), { error: "cooldown", retryAfter: 60 }],
    [failure(503, "SERVICE_UNAVAILABLE"), { error: "unavailable" }],
  ];
  for (const [reply, expected] of send) {
    const { service, scope } = harness({ "POST api/v1/student/setup/parent-codes": [reply] });
    assert.deepEqual(await service.sendParentCode("+201112223334", { scope }), { ok: false, ...expected });
  }
});

test("choosing the level puts only the level id; repeats are safe and refusals map", async () => {
  const { service, requests, scope } = harness({
    "PUT api/v1/student/setup/level": [json(200, { level_id: "secondary-2" }), failure(409, "PROFILE_INCOMPLETE"), failure(400, "INVALID_REQUEST")],
  });
  assert.deepEqual(await service.chooseLevel("secondary-2", { scope }), { ok: true, value: null });
  assert.deepEqual(requests[0]!.body, { level_id: "secondary-2" });
  assert.equal(requests[0]!.method, "PUT");
  assert.deepEqual(await service.chooseLevel("secondary-2", { scope }), { ok: false, error: "profile_incomplete" });
  assert.deepEqual(await service.chooseLevel("secondary-2", { scope }), { ok: false, error: "unavailable" });
});

test("the account phone comes from the access token's phone claim, normalized", async () => {
  const scope = new AccountScope("user-1");
  for (const [claims, expected] of [
    [{ phone: "201001234567" }, "+201001234567"],
    [{ phone: "+201001234567" }, "+201001234567"],
    [{ phone: "" }, null],
    [{}, null],
  ] as const) {
    const { service } = harness({}, { accessToken: token(claims) });
    assert.equal(await service.accountPhone({ scope }), expected);
  }
  const { service } = harness({}, { accessToken: "not-a-jwt" });
  assert.equal(await service.accountPhone({ scope }), null);
});
