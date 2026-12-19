import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { ApiClient, ApiError } from "./client.ts";
import { ApiResultsService } from "./results.ts";

const A = "8f1d2c3b-1111-4222-8333-444455556666";
const B = "9f1d2c3b-1111-4222-8333-444455556666";
const exam = "af1d2c3b-1111-4222-8333-444455556666";

function fixture() {
  return {
    scope: { academy_id: A, period: "90_days", kind: "exam" },
    time_zone: "Africa/Cairo",
    window: { from: "2026-09-17", through: "2026-12-15" },
    academies: [{ id: A, name: "Newton", access: "active" }],
    summary: { count: 1, average_percent: 80 },
    items: [{
      status: "published", id: exam, academy_id: A, title: "Light", kind: "exam", date: "2026-12-14",
      percentage: 80, total: "8.00", max_score: "10.00", feedback: null, open_work: true, review: "released",
      submitted_at: "2026-12-14T07:00:00Z", published_at: "2026-12-14T08:00:00Z", corrected_at: "2026-12-15T08:00:00Z",
    }],
  };
}

function harness(body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const client = new ApiClient({
    origin: "https://edra.test",
    auth: { accessToken: async () => "token" },
    newId: () => "request-id",
    fetch: async (url, init) => {
      calls.push({ url, init });
      return Response.json(body);
    },
  });
  const scope = new AccountScope("student");
  const service = new ApiResultsService(client);
  return { calls, scope, read: () => service.read({ scope, academyId: A, period: "90_days", kind: "exam" }) };
}

test("Results uses current bearer transport and retains exact published score and correction date", async () => {
  const { read, calls } = harness(fixture());
  const result = await read();
  assert.equal(calls[0]?.url, `https://edra.test/api/v1/student/results?academy_id=${A}&period=90_days&kind=exam`);
  assert.equal(new Headers(calls[0]?.init.headers).get("Authorization"), "Bearer token");
  assert.deepEqual(result.scope, { academyId: A, period: "90_days", kind: "exam" });
  assert.equal(result.summary.averagePercent, 80);
  const item = result.items[0];
  assert(item?.status === "published");
  assert.equal(item.total, "8.00");
  assert.equal(item.correctedAt, "2026-12-15T08:00:00Z");
  assert.equal(item.review, "released");
});

test("Results rejects mismatched scope, leaked pending totals, duplicates and suspended Work links", async () => {
  const fixtureBody = fixture();
  const badBodies = [
    { ...fixtureBody, scope: { ...fixtureBody.scope, period: "30_days" } },
    { ...fixtureBody, items: [{ ...fixtureBody.items[0], academy_id: B }] },
    { ...fixtureBody, items: [{ ...fixtureBody.items[0], status: "pending", percentage: null, review: "locked" }] },
    { ...fixtureBody, items: [fixtureBody.items[0], fixtureBody.items[0]] },
    { ...fixtureBody, academies: [{ ...fixtureBody.academies[0], access: "suspended" }] },
  ];
  for (const body of badBodies) {
    await assert.rejects(harness(body).read, (error: unknown) => error instanceof ApiError && error.kind === "unreadable");
  }
});

test("closing the account scope stops a Results read before it sends its request", async () => {
  const { read, calls, scope } = harness(fixture());
  scope.end();
  await assert.rejects(read, (error: unknown) => error instanceof ApiError && error.kind === "cancelled");
  assert.equal(calls.length, 0);
});
