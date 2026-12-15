import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { ApiClient } from "./client.ts";
import { ApiStudentIdsService, decodeStudentIds } from "./studentIds.ts";

const ORIGIN = "https://learn.edra.example";
const NILE = "8f1d2c3b-1111-4222-8333-444455556666";
const DELTA = "9f1d2c3b-1111-4222-8333-444455556666";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const failure = (status: number, code: string) => json(status, { error: { code, message: "Server message", request_id: "req" } });

/** The contract's `Ids` example (web/docs/api/student-home.openapi.yaml). */
const nile = {
  academy: { id: NILE, name: "Nile Physics", slug: "nile-physics", icon: "school", banner_artwork: "physics/orbit", banner_color: null },
  start_year: 2026,
  access: "active",
  record: { full_name: "منى عادل", level_name: "Second Secondary" },
  details: { track_name: "Science", group_name: "Group A", participation_type: "in_person" },
  student_code: "S-104",
  qr_payload: "S-104",
};
const delta = {
  academy: { id: DELTA, name: "Delta Chemistry", slug: "delta-chemistry", icon: "school", banner_artwork: "chemistry/flask", banner_color: "#0f766e" },
  start_year: 2026,
  access: "suspended",
  record: { full_name: "Mona Adel", level_name: "Second Secondary" },
  details: { track_name: null, group_name: null, participation_type: "online_only" },
  student_code: null,
  qr_payload: null,
};

function harness(replies: (Response | "lost")[]) {
  const requests: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
  const api = new ApiClient({
    origin: ORIGIN,
    auth: { accessToken: async () => "bearer-token" },
    newId: () => "id",
    fetch: async (url, init) => {
      requests.push({ url, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body });
      const reply = replies.length > 1 ? replies.shift()! : replies[0]!;
      if (reply === "lost") throw new TypeError("Network request failed");
      return reply;
    },
  });
  return { service: new ApiStudentIdsService(api), requests, call: { scope: new AccountScope("user-1") } };
}

test("the IDs are read with the bearer alone and decoded in response order", async () => {
  const { service, requests, call } = harness([json(200, { ids: [nile, delta] })]);
  const result = await service.list(call);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.url, `${ORIGIN}/api/v1/student/ids`, "no user, record or academy input");
  assert.equal(requests[0]!.method, "GET");
  assert.equal(requests[0]!.body, undefined);
  assert.equal(requests[0]!.headers.Authorization, "Bearer bearer-token");
  assert.deepEqual(result, {
    ok: true,
    value: [
      {
        academy: { id: NILE, name: "Nile Physics", slug: "nile-physics", icon: "school", bannerArtwork: "physics/orbit", bannerColor: null },
        startYear: 2026,
        access: "active",
        record: { fullName: "منى عادل", levelName: "Second Secondary" },
        details: { trackName: "Science", groupName: "Group A", participationType: "in_person" },
        studentCode: "S-104",
        qrPayload: "S-104",
      },
      {
        academy: { id: DELTA, name: "Delta Chemistry", slug: "delta-chemistry", icon: "school", bannerArtwork: "chemistry/flask", bannerColor: "#0f766e" },
        startYear: 2026,
        access: "suspended",
        record: { fullName: "Mona Adel", levelName: "Second Secondary" },
        details: { trackName: null, groupName: null, participationType: "online_only" },
        studentCode: null,
        qrPayload: null,
      },
    ],
  });
});

test("an empty list is valid; a not-started ID and a missing level decode", () => {
  assert.deepEqual(decodeStudentIds({ ids: [] }), []);
  const [registered] = decodeStudentIds({ ids: [{ ...nile, access: "not_started", record: { full_name: "Mona", level_name: null } }] });
  assert.equal(registered!.access, "not_started");
  assert.equal(registered!.record.levelName, null);
});

test("strict decoding refuses every malformed or inconsistent ID", () => {
  const bad: [string, unknown][] = [
    ["no ids array", {}],
    ["payload differs from the code", { ids: [{ ...nile, qr_payload: "S-105" }] }],
    ["payload without a code", { ids: [{ ...nile, student_code: null }] }],
    ["code without a payload", { ids: [{ ...nile, qr_payload: null }] }],
    ["code the scanner would not accept", { ids: [{ ...nile, student_code: "s-104", qr_payload: "s-104" }] }],
    ["code with a URL", { ids: [{ ...nile, student_code: "HTTPS://X", qr_payload: "HTTPS://X" }] }],
    ["code too long", { ids: [{ ...nile, student_code: "A".repeat(21), qr_payload: "A".repeat(21) }] }],
    ["no current year has no ID", { ids: [{ ...nile, access: "no_current_year" }] }],
    ["unknown access", { ids: [{ ...nile, access: "archived" }] }],
    ["academy id not a UUID", { ids: [{ ...nile, academy: { ...nile.academy, id: "nile" } }] }],
    ["blank academy name", { ids: [{ ...nile, academy: { ...nile.academy, name: " " } }] }],
    ["malformed colour", { ids: [{ ...nile, academy: { ...nile.academy, banner_color: "teal" } }] }],
    ["blank record name", { ids: [{ ...nile, record: { ...nile.record, full_name: "" } }] }],
    ["year as a string", { ids: [{ ...nile, start_year: "2026" }] }],
    ["fractional year", { ids: [{ ...nile, start_year: 2026.5 }] }],
    ["missing details", { ids: [{ ...nile, details: undefined }] }],
    ["missing level key", { ids: [{ ...nile, record: { full_name: "Mona" } }] }],
    ["missing code key", { ids: [{ ...nile, student_code: undefined, qr_payload: undefined }] }],
    ["unknown participation", { ids: [{ ...nile, details: { ...nile.details, participation_type: "hybrid" } }] }],
    ["repeated academy", { ids: [nile, { ...nile, record: { ...nile.record } }] }],
  ];
  for (const [label, body] of bad) assert.throws(() => decodeStudentIds(JSON.parse(JSON.stringify(body))), TypeError, label);
});

test("an undecodable response is unavailable, never a partial list", async () => {
  const { service, call } = harness([json(200, { ids: [nile, { ...delta, qr_payload: "X" }] })]);
  assert.deepEqual(await service.list(call), { ok: false, error: "unavailable" });
});

test("failures map by status and code, never by message", async () => {
  const cases: [Response | "lost", string][] = [
    [failure(403, "STUDENT_ACCOUNT_REQUIRED"), "student_required"],
    [failure(403, "FORBIDDEN"), "unavailable"],
    [failure(429, "THROTTLED"), "rate_limited"],
    [failure(503, "SERVICE_UNAVAILABLE"), "unavailable"],
    [failure(400, "AMBIGUOUS_AUTHENTICATION"), "unavailable"],
    ["lost", "network"],
  ];
  for (const [reply, error] of cases) {
    const { service, call } = harness([reply]);
    assert.deepEqual(await service.list(call), { ok: false, error }, error);
  }
});

test("a second 401 after the one refresh is unauthenticated", async () => {
  const { service, requests, call } = harness([failure(401, "UNAUTHENTICATED"), failure(401, "UNAUTHENTICATED")]);
  assert.deepEqual(await service.list(call), { ok: false, error: "unauthenticated" });
  assert.equal(requests.length, 2);
});

test("an ended account is cancelled before any request", async () => {
  const { service, requests, call } = harness([json(200, { ids: [nile] })]);
  call.scope.end();
  assert.deepEqual(await service.list(call), { ok: false, error: "cancelled" });
  assert.equal(requests.length, 0);
});
