import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { ApiClient } from "./client.ts";
import { ApiJoinService, completionBody, decodeJoinState, type Confirmation } from "./invitations.ts";

const ORIGIN = "https://learn.edra.example";
const TOKEN = "A".repeat(20) + "_-" + "b".repeat(21);
const ACADEMY_ID = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789ab";
const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const CONFIRMATION = "a".repeat(64) as Confirmation;
const FRESH = "b".repeat(64);
const invite = { kind: "student", token: TOKEN } as const;
const booking = { kind: "booking", token: TOKEN } as const;
const academy = { id: ACADEMY_ID, name: "Newton Academy", slug: "newton", icon: "physics/orbit" };

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const failure = (status: number, code: string, details?: unknown) =>
  json(status, { error: { code, message: "Server message", request_id: "req", ...(details ? { details } : {}) } });

function harness(replies: (Response | "lost")[]) {
  const requests: { url: string; headers: Record<string, string>; body: unknown }[] = [];
  const api = new ApiClient({
    origin: ORIGIN,
    auth: { accessToken: async () => "bearer-token" },
    newId: () => "id",
    fetch: async (url, init) => {
      requests.push({ url, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined });
      const reply = replies.length > 1 ? replies.shift()! : replies[0]!;
      if (reply === "lost") throw new TypeError("Network request failed");
      return reply;
    },
  });
  return { service: new ApiJoinService(api), requests, call: { scope: new AccountScope("user-1") } };
}

const existing = {
  result: "existing",
  academy,
  student: { full_name: "Maya Hassan", level_name: "Second Secondary", track_name: "Science", group_name: "Saturday A", student_code: "NA-0042" },
  confirmation: CONFIRMATION,
};

test("resolution sends only the reference with the bearer and decodes the reviewed record", async () => {
  const { service, requests, call } = harness([json(200, existing)]);
  const outcome = await service.resolve(invite, call);
  assert.deepEqual(requests[0]!.body, { kind: "invite", token: TOKEN });
  assert.equal(requests[0]!.url, `${ORIGIN}/api/v1/student/invitations/resolution`);
  assert.equal(requests[0]!.headers.Authorization, "Bearer bearer-token");
  assert.equal(requests[0]!.headers["Idempotency-Key"], undefined);
  assert.deepEqual(outcome, {
    ok: true,
    value: {
      result: "existing",
      academy: { id: ACADEMY_ID, name: "Newton Academy", icon: "physics/orbit" },
      student: { fullName: "Maya Hassan", levelName: "Second Secondary", trackName: "Science", groupName: "Saturday A", studentCode: "NA-0042" },
      confirmation: CONFIRMATION,
    },
  });
});

test("completion bodies carry the intent, opaque confirmation and choice only", () => {
  assert.deepEqual(completionBody(invite, { intent: "connect", confirmation: CONFIRMATION }), {
    kind: "invite",
    token: TOKEN,
    intent: "connect",
    confirmation: CONFIRMATION,
  });
  assert.deepEqual(completionBody(booking, { intent: "enroll", confirmation: CONFIRMATION, trackId: null, groupId: GROUP_ID }), {
    kind: "booking",
    token: TOKEN,
    intent: "enroll",
    confirmation: CONFIRMATION,
    track_id: null,
    group_id: GROUP_ID,
  });
});

test("ENTRY_CHANGED returns the fresh resolution; other refusals map by code", async () => {
  const fresh = { ...existing, student: { ...existing.student, group_name: "Sunday B" }, confirmation: FRESH };
  let { service, call } = harness([failure(409, "ENTRY_CHANGED", { state: fresh })]);
  const changed = await service.complete(invite, { intent: "connect", confirmation: CONFIRMATION }, call);
  assert.equal(changed.ok, false);
  assert.ok(!changed.ok && changed.error === "entry_changed" && changed.state.result === "existing" && changed.state.confirmation === FRESH);

  ({ service, call } = harness([failure(409, "ENTRY_CHANGED", { state: { result: "bogus" } })]));
  assert.deepEqual(await service.complete(invite, { intent: "connect", confirmation: CONFIRMATION }, call), { ok: false, error: "unavailable" });
  ({ service, call } = harness([failure(403, "STUDENT_ACCOUNT_REQUIRED")]));
  assert.deepEqual(await service.resolve(invite, call), { ok: false, error: "student_required" });
  ({ service, call } = harness([failure(400, "INVALID_REQUEST")]));
  assert.deepEqual(await service.resolve(invite, call), { ok: false, error: "invalid" });
  ({ service, call } = harness([failure(400, "INVALID_REQUEST")]));
  assert.deepEqual(await service.complete(invite, { intent: "connect", confirmation: CONFIRMATION }, call), { ok: false, error: "unavailable" });
  ({ service, call } = harness(["lost"]));
  assert.deepEqual(await service.complete(invite, { intent: "connect", confirmation: CONFIRMATION }, call), { ok: false, error: "network" });
});

test("a constructed or malformed confirmation and foreign ids are never sent", async () => {
  const { service, requests, call } = harness([json(200, { result: "connected", academy })]);
  assert.deepEqual(await service.complete(invite, { intent: "connect", confirmation: "not-hex" as Confirmation }, call), { ok: false, error: "unavailable" });
  assert.deepEqual(
    await service.complete(booking, { intent: "enroll", confirmation: CONFIRMATION, trackId: "../x", groupId: null }, call),
    { ok: false, error: "unavailable" },
  );
  assert.equal(requests.length, 0);
});

test("join states decode strictly and drop fields that belong to other results", () => {
  const enroll = decodeJoinState({
    result: "enroll",
    academy,
    confirmation: CONFIRMATION,
    returning: true,
    group_optional: false,
    programs: [
      {
        level_id: "secondary-2",
        level_name: "Second Secondary",
        track_id: null,
        track_name: null,
        groups: [{ id: GROUP_ID, name: "Saturday A", full: false, seats_left: 3, slots: [{ weekday: 6, starts_at: "16:00", location: null }] }],
      },
    ],
    student: existing.student,
  });
  assert.equal(enroll.result, "enroll");
  assert.equal("student" in enroll, false);
  const help = decodeJoinState({ result: "staff_help", reason: "archived", academy, student: existing.student, confirmation: CONFIRMATION });
  assert.deepEqual(help, { result: "staff_help", academy: { id: ACADEMY_ID, name: "Newton Academy", icon: "physics/orbit" }, reason: "archived" });
  assert.deepEqual(decodeJoinState({ result: "form" }), { result: "form", academy: null });
  for (const bad of [
    { result: "existing", academy, student: existing.student },
    { result: "existing", academy, student: existing.student, confirmation: "A".repeat(64) },
    { result: "connected" },
    { result: "connected", academy: { ...academy, id: "1" } },
    { result: "teleport", academy },
    { result: "staff_help", reason: "bribe" },
  ]) {
    assert.throws(() => decodeJoinState(bad), JSON.stringify(bad));
  }
});
