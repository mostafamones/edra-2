import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { ApiAcademiesService, decodeAcademies, decodeAcademyDetail } from "./academies.ts";
import { ApiClient } from "./client.ts";

const ORIGIN = "https://learn.edra.example";
const ID = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789ab";
const OTHER = "7f1c2f0e-8a4b-4c1d-9e2f-0123456789ab";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const failure = (status: number, code: string) => json(status, { error: { code, message: "Server message", request_id: "req" } });

function harness(replies: (Response | "lost")[]) {
  const requests: { url: string; method: string; headers: Record<string, string> }[] = [];
  const api = new ApiClient({
    origin: ORIGIN,
    auth: { accessToken: async () => "bearer-token" },
    newId: () => "id",
    fetch: async (url, init) => {
      requests.push({ url, method: init.method ?? "GET", headers: init.headers as Record<string, string> });
      const reply = replies.length > 1 ? replies.shift()! : replies[0]!;
      if (reply === "lost") throw new TypeError("Network request failed");
      return reply;
    },
  });
  return { service: new ApiAcademiesService(api), requests, call: { scope: new AccountScope("user-1") } };
}

const detail = {
  academy: { id: ID, name: "Newton Academy", slug: "newton", icon: "physics/orbit" },
  start_year: 2026,
  access: "not_started",
  record: { full_name: "Maya Hassan", level_name: "Second Secondary", track_name: null, group_name: "Group A", participation_type: "in_person" },
};

test("the list reads connected academies with the bearer and nothing else", async () => {
  const { service, requests, call } = harness([
    json(200, { academies: [{ id: ID, name: "Newton Academy", slug: "newton", access: "active", participation_type: null }] }),
  ]);
  const result = await service.list(call);
  assert.equal(requests[0]!.url, `${ORIGIN}/api/v1/student/academies`);
  assert.equal(requests[0]!.method, "GET");
  assert.equal(requests[0]!.headers.Authorization, "Bearer bearer-token");
  assert.deepEqual(result, { ok: true, value: [{ id: ID, name: "Newton Academy", slug: "newton", access: "active", participationType: null }] });
});

test("the detail decodes access and the current-year record for the requested academy only", async () => {
  const { service, requests, call } = harness([json(200, detail)]);
  const result = await service.detail(ID, call);
  assert.equal(requests[0]!.url, `${ORIGIN}/api/v1/student/academies/${ID}`);
  assert.deepEqual(result, {
    ok: true,
    value: {
      academy: { id: ID, name: "Newton Academy", slug: "newton", icon: "physics/orbit" },
      startYear: 2026,
      access: "not_started",
      record: { fullName: "Maya Hassan", levelName: "Second Secondary", trackName: null, groupName: "Group A", participationType: "in_person" },
    },
  });
  assert.throws(() => decodeAcademyDetail(detail, OTHER), "an answer for another academy is unreadable");
  assert.deepEqual(decodeAcademyDetail({ ...detail, record: null, start_year: null }, ID).record, null);
});

test("malformed lists and details are refused", () => {
  assert.throws(() => decodeAcademies({ academies: [{ id: ID, name: "A", access: "unknown" }] }));
  assert.throws(() => decodeAcademies({ academies: [{ id: ID, name: "A", access: "active" }, { id: ID, name: "B", access: "active" }] }));
  assert.throws(() => decodeAcademies({ academies: [{ id: "not-a-uuid", name: "A", access: "active" }] }));
  assert.throws(() => decodeAcademyDetail({ ...detail, start_year: "2026" }));
  assert.deepEqual(decodeAcademies({ academies: [] }), []);
});

test("failures map by status and code", async () => {
  const cases: [Response | "lost", string][] = [
    [failure(404, "NOT_FOUND"), "not_connected"],
    [failure(403, "STUDENT_ACCOUNT_REQUIRED"), "student_required"],
    [failure(403, "ACCOUNT_PHONE_UNVERIFIED"), "phone_unverified"],
    [failure(429, "THROTTLED"), "rate_limited"],
    [failure(503, "SERVICE_UNAVAILABLE"), "unavailable"],
    [json(200, { academy: { id: OTHER, name: "Other" }, access: "active" }), "unavailable"],
    ["lost", "network"],
  ];
  for (const [reply, error] of cases) {
    const { service, call } = harness([reply]);
    assert.deepEqual(await service.detail(ID, call), { ok: false, error }, error);
  }
});

test("a non-UUID academy id is never requested", async () => {
  const { service, requests, call } = harness([json(200, detail)]);
  assert.deepEqual(await service.detail("../setup", call), { ok: false, error: "not_connected" });
  assert.equal(requests.length, 0);
});
