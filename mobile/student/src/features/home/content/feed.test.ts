import assert from "node:assert/strict";
import { test } from "node:test";

import type { StudentHome, StudentHomeCall, StudentHomeResult, StudentHomeService } from "../../../api/studentHome.ts";
import { AccountScope } from "../../../core/scope.ts";
import { deferred, flush } from "../../registration/testSupport.ts";
import { ALL_ACADEMIES, academySelection } from "../selection.ts";
import { HomeFeedModel, homeSummarySource } from "./feed.ts";
import { HOME_CONTENT_MESSAGES } from "./messages.ts";

const A = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789a1";
const B = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789b2";

const home = (academyId: string | null, overrides: Partial<StudentHome> = {}): StudentHome => ({
  academyId,
  date: "2026-12-15",
  timeZone: "Africa/Cairo",
  account: { name: "Maya Hassan", avatarUrl: null },
  unread: 1,
  academies: [],
  continueLearning: [],
  nextClass: null,
  today: [],
  results: null,
  attendance: null,
  unavailable: [],
  ...overrides,
});

type Reply = StudentHomeResult | Promise<StudentHomeResult>;

function harness(reply: (call: StudentHomeCall, index: number) => Reply) {
  const calls: (string | null)[] = [];
  const service: StudentHomeService = { read: async (call) => (calls.push(call.academyId), reply(call, calls.length - 1)) };
  const scope = new AccountScope("user-1");
  let lost = 0;
  const feed = new HomeFeedModel({ service, scope, onContextLost: () => (lost += 1) });
  return { feed, calls, scope, lost: () => lost };
}

const ok = (call: StudentHomeCall): StudentHomeResult => ({ ok: true, value: home(call.academyId) });

test("loads the selection; an unbound feed stays idle and reads nothing", async () => {
  const { feed, calls } = harness(ok);
  assert.equal(feed.stateFor(academySelection(A)).status, "loading", "not switched yet: never another academy's items");
  feed.show(academySelection(A), 0);
  assert.equal(feed.state.status, "loading");
  await flush();
  assert.equal(feed.state.status, "ready");
  assert.equal(feed.stateFor(academySelection(A)).status, "ready");
  assert.equal(feed.stateFor(ALL_ACADEMIES).status, "loading");
  assert.deepEqual(calls, [A]);
  assert.equal(feed.account?.name, "Maya Hassan");
  assert.equal(feed.unread, 1);
  feed.show(academySelection(A), 0);
  assert.deepEqual(calls, [A], "the same selection is not re-read");

  const unbound = new HomeFeedModel({ service: null, scope: new AccountScope("user-1"), onContextLost: () => {} });
  unbound.show(ALL_ACADEMIES, 0);
  assert.equal(unbound.bound, false);
  assert.equal(unbound.stateFor(ALL_ACADEMIES).status, "idle");
});

test("a newer selection drops a late answer for the previous academy", async () => {
  const first = deferred<StudentHomeResult>();
  const { feed, calls } = harness((call, index) => (index === 0 ? first.promise : ok(call)));
  feed.show(academySelection(A), 0);
  feed.show(academySelection(B), 0);
  await flush();
  first.resolve({ ok: true, value: home(A, { account: { name: "Late", avatarUrl: null } }) });
  await flush();
  assert.deepEqual(calls, [A, B]);
  assert.equal(feed.state.status === "ready" && feed.state.home.academyId, B);
  assert.equal(feed.account?.name, "Maya Hassan", "the late answer committed nothing");
});

test("a refresh keeps the current content; its failure is an inline warning, a first failure offers Try again", async () => {
  let fail = false;
  const { feed, calls } = harness((call) => (fail ? { ok: false, error: "network" } : ok(call)));
  feed.show(ALL_ACADEMIES, 0);
  await flush();
  fail = true;
  feed.show(ALL_ACADEMIES, 1);
  assert.equal(feed.refreshing, true);
  assert.equal(feed.state.status, "ready", "the view stays while refreshing");
  await flush();
  assert.equal(feed.refreshing, false);
  assert.equal(feed.state.status, "ready");
  assert.equal(feed.refreshError, HOME_CONTENT_MESSAGES.network);
  fail = false;
  feed.retry();
  await flush();
  assert.equal(feed.refreshError, null);
  assert.deepEqual(calls, [null, null, null]);

  fail = true;
  feed.show(academySelection(A), 1);
  await flush();
  assert.deepEqual(feed.state, { status: "failed", message: HOME_CONTENT_MESSAGES.network });
  fail = false;
  feed.retry();
  assert.equal(feed.state.status, "loading");
  await flush();
  assert.equal(feed.state.status, "ready");
});

test("a failed account or notifications source keeps the previous greeting and unread state", async () => {
  let index = 0;
  const { feed } = harness((call) =>
    index++ === 0
      ? ok(call)
      : { ok: true, value: home(call.academyId, { account: { name: null, avatarUrl: null }, unread: 0, unavailable: [{ section: "account", academyId: null }, { section: "notifications", academyId: null }] }) },
  );
  feed.show(ALL_ACADEMIES, 0);
  await flush();
  feed.show(ALL_ACADEMIES, 1);
  await flush();
  assert.equal(feed.account?.name, "Maya Hassan");
  assert.equal(feed.unread, 1);
});

test("a disconnected academy or lost authority clears the content and asks Home to reload its academies", async () => {
  for (const error of ["not_connected", "student_required"] as const) {
    let fail = false;
    const { feed, lost, calls } = harness((call) => (fail ? { ok: false, error } : ok(call)));
    feed.show(academySelection(A), 0);
    await flush();
    assert.equal(feed.account?.name, "Maya Hassan");
    fail = true;
    feed.retry();
    await flush();
    assert.equal(feed.account, null);
    assert.equal(feed.unread, null);
    assert.deepEqual(feed.academies, []);
    assert.equal(lost(), 1);
    assert.equal(feed.state.status, "loading");
    // Home reloads (no selection while loading), then shows the same academy again: it is re-read.
    fail = false;
    feed.show(null, 0);
    feed.show(academySelection(A), 0);
    await flush();
    assert.equal(feed.state.status, "ready");
    assert.deepEqual(calls, [A, A, A]);
  }
});

test("nothing commits after the account ends or the feed is disposed", async () => {
  const pending = deferred<StudentHomeResult>();
  const { feed, scope } = harness(() => pending.promise);
  feed.show(ALL_ACADEMIES, 0);
  scope.end();
  pending.resolve({ ok: true, value: home(null) });
  await flush();
  assert.equal(feed.state.status, "loading");
  assert.equal(feed.account, null);

  const later = deferred<StudentHomeResult>();
  const other = harness(() => later.promise);
  other.feed.show(ALL_ACADEMIES, 0);
  other.feed.dispose();
  later.resolve({ ok: true, value: home(null) });
  await flush();
  assert.equal(other.feed.state.status, "loading");
});

test("empty Home's summary comes from All academies and ignores failed sources", async () => {
  let unavailable: StudentHome["unavailable"] = [];
  const service: StudentHomeService = {
    read: async (call) => ({ ok: true, value: home(call.academyId, { unread: 2, account: { name: "Maya", avatarUrl: "https://cdn.example/a.png" }, unavailable }) }),
  };
  const source = homeSummarySource(service);
  const scope = new AccountScope("user-1");
  assert.deepEqual(await source.read({ scope }), { preferredName: "Maya", hasUnread: true, avatarUrl: "https://cdn.example/a.png" });
  unavailable = [{ section: "account", academyId: null }, { section: "notifications", academyId: null }];
  assert.deepEqual(await source.read({ scope }), { preferredName: null, hasUnread: null, avatarUrl: null });
  await assert.rejects(homeSummarySource({ read: async () => ({ ok: false, error: "network" }) }).read({ scope }));
});
