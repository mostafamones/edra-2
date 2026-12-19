import assert from "node:assert/strict";
import { test } from "node:test";

import type { ConnectedAcademy } from "../../api/academies.ts";
import type { AttendanceResult, ClassTarget } from "../../api/attendance.ts";
import { AccountScope } from "../../core/scope.ts";
import { AttendanceRead, classAcademy, classReadKey, historyReadKey } from "./read.ts";

const ok = (value: string): AttendanceResult<string> => ({ ok: true, value });
const recheckUnexpected = () => assert.fail("academy recheck");

test("the authorized view survives a refresh, a temporary failure, and a lesson round trip", async () => {
  const refresh = Promise.withResolvers<AttendanceResult<string>>();
  const resume = Promise.withResolvers<AttendanceResult<string>>();
  const responses = [Promise.resolve(ok("original")), refresh.promise, resume.promise, Promise.resolve(ok("updated"))];
  const read = new AttendanceRead(new AccountScope("student"), () => responses.shift()!);
  await read.refresh(recheckUnexpected);

  const pending = read.refresh(recheckUnexpected);
  assert.equal(read.snapshot().data, "original");
  refresh.resolve({ ok: false, error: "network" });
  await pending;
  assert.equal(read.snapshot().data, "original");
  assert.equal(read.snapshot().error, "network");

  read.pause();
  const returned = read.refresh(recheckUnexpected);
  assert.equal(read.snapshot().data, "original");
  assert.equal(read.snapshot().error, "network");
  resume.resolve({ ok: false, error: "rate_limited" });
  await returned;
  await read.refresh(recheckUnexpected, true);
  assert.deepEqual(read.snapshot(), { data: "updated", error: null, retrying: false });
});

for (const error of ["forbidden", "not_found"] as const) {
  test(`${error} clears the view and academy revalidation cannot retry the denied query automatically`, async () => {
    const retry = Promise.withResolvers<AttendanceResult<string>>();
    const responses = [Promise.resolve(ok("previous")), Promise.resolve({ ok: false, error } as const), retry.promise];
    let checks = 0;
    let requests = 0;
    const read = new AttendanceRead(new AccountScope("student"), () => responses[requests++]!);
    const reloadAcademies = () => {
      checks += 1;
      assert.equal(read.snapshot().data, null);
      void read.refresh(reloadAcademies);
    };

    await read.refresh(reloadAcademies);
    await read.refresh(reloadAcademies);
    assert.deepEqual(read.snapshot(), { data: null, error, retrying: false });
    assert.equal(requests, 2);
    assert.equal(checks, 1);

    const pending = read.refresh(reloadAcademies, true);
    await read.refresh(reloadAcademies);
    assert.equal(requests, 3);
    assert.equal(read.snapshot().data, null);
    retry.resolve(ok("reauthorized"));
    await pending;
    assert.equal(read.snapshot().data, "reauthorized");
    assert.equal(checks, 1);
  });
}

test("a superseded denial and an ended account cannot commit or recheck academies", async () => {
  const scope = new AccountScope("student");
  const outdated = Promise.withResolvers<AttendanceResult<string>>();
  const ended = Promise.withResolvers<AttendanceResult<string>>();
  const responses = [outdated.promise, Promise.resolve(ok("current")), ended.promise];
  const read = new AttendanceRead(scope, () => responses.shift()!);
  const pending = read.refresh(recheckUnexpected);
  read.pause();
  await read.refresh(recheckUnexpected);
  outdated.resolve({ ok: false, error: "not_found" });
  await pending;
  assert.equal(read.snapshot().data, "current");

  const inFlight = read.refresh(recheckUnexpected);
  scope.end();
  ended.resolve(ok("late"));
  await inFlight;
  assert.equal(read.snapshot().data, null);
});

test("an unauthenticated result drops authorized data and leaves recovery to the account session", async () => {
  const responses = [ok("previous"), { ok: false, error: "unauthenticated" } as const];
  const read = new AttendanceRead(new AccountScope("student"), async () => responses.shift()!);
  await read.refresh(recheckUnexpected);
  await read.refresh(recheckUnexpected);
  assert.equal(read.snapshot().data, null);
  assert.equal(read.snapshot().error, "unauthenticated");
});

const academy: ConnectedAcademy = { id: "academy", name: "Academy", slug: null, participationType: "in_person", access: "active" };
const suspended = { ...academy, access: "suspended" } as const;
const target: ClassTarget = { academyId: academy.id, sessionId: null, scheduleId: "schedule", startsAt: "2026-12-07T17:00:00Z" };

test("history keys change with filters and member access while ignoring member order", () => {
  const other = { ...academy, id: "other" };
  const key = historyReadKey([academy, other], null, "30_days", null);
  assert.equal(historyReadKey([other, academy], null, "30_days", null), key);
  assert.notEqual(historyReadKey([suspended, other], null, "30_days", null), key);
  assert.notEqual(historyReadKey([academy], null, "30_days", null), key);
  assert.notEqual(historyReadKey([academy, other], academy.id, "30_days", null), key);
  assert.notEqual(historyReadKey([academy, other], null, "90_days", null), key);
  assert.notEqual(historyReadKey([academy, other], null, "30_days", "absent"), key);
});

test("a class needs a connected in-person academy with a current year and its key includes the occurrence and access", () => {
  assert.equal(classAcademy([], target), undefined);
  assert.equal(classAcademy([{ ...academy, access: "no_current_year" }], target), undefined);
  assert.equal(classAcademy([{ ...academy, participationType: "online_only" }], target), undefined);
  assert.equal(classAcademy([suspended], target), suspended);
  const key = classReadKey(target, academy);
  assert.notEqual(classReadKey(target, suspended), key);
  assert.notEqual(classReadKey({ ...target, startsAt: "2026-12-08T17:00:00Z" }, academy), key);
  assert.notEqual(classReadKey({ ...target, sessionId: "class", scheduleId: null, startsAt: undefined }, academy), key);
});
