import assert from "node:assert/strict";
import { test } from "node:test";

import type { InvitationPreviewResult } from "../../api/invitationPreview.ts";
import type { Confirmation, JoinIntent, JoinOutcome, JoinService, JoinState } from "../../api/invitations.ts";
import { AccountScope } from "../../core/scope.ts";
import type { PendingInvitation } from "../../links/pendingInvitation.ts";
import { deferred, flush } from "../registration/testSupport.ts";
import { JoinFlow } from "./joinFlow.ts";
import { JOIN_MESSAGES, academicYear, exitMessage } from "./messages.ts";

const TOKEN = "A".repeat(43);
const ACADEMY = { id: "6f1c2f0e-8a4b-4c1d-9e2f-0123456789ab", name: "Newton Academy", icon: "physics/orbit" };
const FIRST = "a".repeat(64) as Confirmation;
const SECOND = "b".repeat(64) as Confirmation;
const RECORD = { fullName: "Maya Hassan", levelName: "Second Secondary", trackName: null, groupName: "Saturday A", studentCode: null };
const existing = (confirmation = FIRST): JoinState => ({ result: "existing", academy: ACADEMY, student: RECORD, confirmation });
const enroll: JoinState = { result: "enroll", academy: ACADEMY, confirmation: FIRST, returning: false, programs: [], groupOptional: true };
const preview: InvitationPreviewResult = {
  ok: true,
  value: { kind: "invite", academy: { name: "Newton Academy", icon: "physics/orbit", bannerArtwork: "physics/orbit", bannerColor: null }, startYear: 2026 },
};

type Script = { resolve: JoinOutcome[]; complete: JoinOutcome[] };

function setup(script: Partial<Script>, options: { preview?: InvitationPreviewResult | Promise<InvitationPreviewResult>; invitation?: PendingInvitation } = {}) {
  const calls: { op: "resolve" | "complete"; intent?: JoinIntent }[] = [];
  const queues: Script = { resolve: [...(script.resolve ?? [])], complete: [...(script.complete ?? [])] };
  const next = (queue: JoinOutcome[]) => (queue.length > 1 ? queue.shift()! : queue[0]!);
  const join: JoinService = {
    resolve: async () => {
      calls.push({ op: "resolve" });
      return next(queues.resolve);
    },
    complete: async (_invitation, intent) => {
      calls.push({ op: "complete", intent });
      return next(queues.complete);
    },
  };
  const events: string[] = [];
  const cleared: PendingInvitation[] = [];
  const scope = new AccountScope("user-1");
  const invitation = options.invitation ?? { kind: "student", token: TOKEN, receivedAt: 1 };
  const flow = new JoinFlow({
    join,
    preview: async () => options.preview ?? preview,
    scope,
    invitation,
    onConnected: () => events.push("connected"),
    clear: async (value) => {
      events.push("clear");
      cleared.push(value);
    },
  });
  return { flow, calls, cleared, scope, events };
}

test("an existing record waits for explicit confirmation, then connects and clears the invitation", async () => {
  const { flow, calls, cleared, events } = setup({ resolve: [{ ok: true, value: existing() }], complete: [{ ok: true, value: { result: "connected", academy: ACADEMY } }] });
  flow.start();
  await flush();
  assert.equal(flow.phase, "review");
  assert.equal(flow.academyName, "Newton Academy");
  assert.deepEqual(calls, [{ op: "resolve" }]);
  await flow.confirm();
  assert.deepEqual(calls[1], { op: "complete", intent: { intent: "connect", confirmation: FIRST } });
  assert.equal(flow.phase, "connected");
  assert.deepEqual(flow.joined, { academy: ACADEMY, alreadyConnected: false, artwork: "physics/orbit", artworkColor: null, startYear: 2026 });
  assert.equal(cleared.length, 1);
  assert.deepEqual(events, ["connected", "clear"]);
});

test("a lost completion repeats the same request and never assumes the outcome", async () => {
  const { flow, calls } = setup({
    resolve: [{ ok: true, value: existing() }],
    complete: [{ ok: false, error: "network" }, { ok: true, value: { result: "connected", academy: ACADEMY } }],
  });
  flow.start();
  await flush();
  await flow.confirm();
  assert.equal(flow.phase, "review");
  assert.equal(flow.error, JOIN_MESSAGES.network);
  assert.equal(flow.pendingConfirmation, true);
  flow.dispute(true);
  assert.equal(flow.disputed, false);
  await flow.confirm();
  assert.deepEqual(calls.slice(1).map((call) => call.intent), [
    { intent: "connect", confirmation: FIRST },
    { intent: "connect", confirmation: FIRST },
  ]);
  assert.equal(flow.phase, "connected");
});

test("ENTRY_CHANGED shows the fresh record and confirms only with its new confirmation", async () => {
  const fresh = existing(SECOND);
  const { flow, calls } = setup({
    resolve: [{ ok: true, value: existing() }],
    complete: [{ ok: false, error: "entry_changed", state: fresh }, { ok: true, value: { result: "connected", academy: ACADEMY } }],
  });
  flow.start();
  await flush();
  await flow.confirm();
  assert.equal(flow.phase, "review");
  assert.equal(flow.notice, JOIN_MESSAGES.entryChanged);
  assert.equal(flow.state, fresh);
  await flow.confirm();
  assert.deepEqual(calls[2]!.intent, { intent: "connect", confirmation: SECOND });
});

test("already connected opens the academy without a completion", async () => {
  const { flow, calls, cleared } = setup({ resolve: [{ ok: true, value: { result: "connected", academy: ACADEMY } }] });
  flow.start();
  await flush();
  assert.deepEqual(flow.joined, { academy: ACADEMY, alreadyConnected: true, artwork: "physics/orbit", artworkColor: null, startYear: 2026 });
  assert.equal(calls.length, 1);
  assert.equal(cleared.length, 1);
});

test("safe exits create nothing; invalid invitations are cleared, retryable exits keep them", async () => {
  for (const state of [
    { result: "staff_help", academy: ACADEMY, reason: "archived" },
    { result: "staff_help", academy: ACADEMY, reason: "conflict" },
    { result: "staff_help", academy: null, reason: "details" },
    { result: "closed", academy: ACADEMY },
    { result: "level_unavailable", academy: ACADEMY },
    { result: "unavailable", academy: null },
    { result: "form", academy: null },
  ] as JoinState[]) {
    const { flow, calls, cleared } = setup({ resolve: [{ ok: true, value: state }] });
    flow.start();
    await flush();
    assert.equal(flow.phase, "exit", state.result);
    assert.ok(flow.exit && exitMessage(flow.exit));
    await flow.confirm();
    assert.equal(calls.length, 1, "no completion from an exit");
    assert.equal(cleared.length, 0);
  }
  const { flow, cleared } = setup({ resolve: [{ ok: true, value: { result: "invalid", academy: null } }] });
  flow.start();
  await flush();
  assert.equal(flow.phase, "exit");
  assert.equal(cleared.length, 1);
});

test("an invalid preview ends the flow before any resolution is shown", async () => {
  const gate = deferred<JoinOutcome>();
  const { flow, cleared } = setup({}, { preview: { ok: false, error: "invalid" } });
  (flow as unknown as { deps: { join: JoinService } }).deps.join.resolve = () => gate.promise;
  flow.start();
  await flush();
  assert.equal(flow.phase, "exit");
  assert.equal(flow.exit?.result, "invalid");
  gate.resolve({ ok: true, value: existing() });
  await flush();
  assert.equal(flow.phase, "exit", "the late resolution is ignored");
  assert.equal(cleared.length, 1);
});

test("a changed choice during enrollment resolves again and keeps the last choice", async () => {
  const { flow, calls } = setup({
    resolve: [{ ok: true, value: enroll }],
    complete: [{ ok: true, value: { result: "group_full", academy: ACADEMY } }],
  });
  flow.start();
  await flush();
  assert.equal(flow.enrollment?.kind, "invite");
  await flow.enroll({ trackId: null, groupId: "11111111-1111-4111-8111-111111111111" });
  await flush();
  assert.deepEqual(calls.map((call) => call.op), ["resolve", "complete", "resolve"]);
  assert.equal(flow.phase, "enroll");
  assert.equal(flow.notice, JOIN_MESSAGES.choiceChanged);
  assert.deepEqual(flow.lastChoice, { trackId: null, groupId: "11111111-1111-4111-8111-111111111111" });
});

test("answers for an ended account or a disposed flow are ignored", async () => {
  const gate = deferred<JoinOutcome>();
  const { flow, scope } = setup({});
  (flow as unknown as { deps: { join: JoinService } }).deps.join.resolve = () => gate.promise;
  flow.start();
  scope.end();
  gate.resolve({ ok: true, value: existing() });
  await flush();
  assert.equal(flow.phase, "resolving");
  assert.equal(flow.state, null);
});

test("setup, staff accounts and resolution failures route safely", async () => {
  let { flow } = setup({ resolve: [{ ok: true, value: { result: "setup_required", academy: null } }] });
  flow.start();
  await flush();
  assert.equal(flow.phase, "setup");
  ({ flow } = setup({ resolve: [{ ok: false, error: "student_required" }] }));
  flow.start();
  await flush();
  assert.equal(flow.phase, "blocked");
  ({ flow } = setup({ resolve: [{ ok: true, value: { result: "unverified", academy: null } }] }));
  flow.start();
  await flush();
  assert.equal(flow.phase, "setup");
  ({ flow } = setup({ resolve: [{ ok: false, error: "network" }, { ok: true, value: existing() }] }));
  flow.start();
  await flush();
  assert.equal(flow.phase, "failed");
  flow.retry();
  await flush();
  assert.equal(flow.phase, "review");
});

test("disputing the shown record sends nothing", async () => {
  const { flow, calls } = setup({ resolve: [{ ok: true, value: existing() }] });
  flow.start();
  await flush();
  flow.dispute(true);
  await flow.confirm();
  assert.equal(calls.length, 1);
  flow.dispute(false);
  assert.equal(flow.disputed, false);
});

test("academic year labels", () => {
  assert.equal(academicYear(2026), "Academic year 2026–27");
  assert.equal(academicYear(2099), "Academic year 2099–00");
});

test("a late invalid preview cannot discard a lost enrollment or replace its retry", async () => {
  const gate = deferred<InvitationPreviewResult>();
  const { flow, calls, cleared } = setup({
    resolve: [{ ok: true, value: enroll }],
    complete: [{ ok: false, error: "network" }, { ok: true, value: { result: "connected", academy: ACADEMY } }],
  }, { preview: gate.promise });
  flow.start();
  await flush();
  await flow.enroll({ trackId: null, groupId: null });
  gate.resolve({ ok: false, error: "invalid" });
  await flush();
  flow.retry();
  assert.equal(flow.preview.status, "failed");
  assert.equal(flow.pendingEnrollment, true);
  assert.equal(cleared.length, 0);
  await flow.enroll(null);
  assert.deepEqual(calls[2], calls[1]);
  assert.equal(flow.phase, "connected");
});
