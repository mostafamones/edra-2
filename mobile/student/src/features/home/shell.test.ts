import assert from "node:assert/strict";
import { test } from "node:test";

import type { AcademyDetail, ConnectedAcademy } from "../../api/academies.ts";
import { AccountScope } from "../../core/scope.ts";
import { deferred, flush } from "../registration/testSupport.ts";
import { StudentSummaryModel, allowedSections, hasTabs, shellTabs, type StudentSummary } from "./seams.ts";
import { ALL_ACADEMIES, academySelection, accessLabel, greeting, homeDate, idTarget, initials, msUntilNextLocalMidnight, otherAcademies, sameSelection, selectionLabel, watchLocalDate } from "./selection.ts";

const A = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789a1";
const B = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789b2";
const academy = (id: string, name: string, access: ConnectedAcademy["access"] = "active"): ConnectedAcademy => ({ id, name, slug: null, access, participationType: "in_person" });
const academies = [academy(A, "Newton"), academy(B, "Atlas English", "suspended")];
const detail = (access: AcademyDetail["access"]): AcademyDetail => ({ academy: { id: A, name: "Newton", slug: null, icon: null }, startYear: 2026, access, record: null });

test("greeting and avatar use only a preferred name", () => {
  assert.equal(greeting("Maya"), "Hi, Maya");
  assert.equal(greeting("  "), "Hi");
  assert.equal(greeting(null), "Hi");
  assert.equal(initials("Maya Hassan"), "MH");
  assert.equal(initials("maya"), "M");
  assert.equal(initials("مريم أحمد"), "مأ");
  assert.equal(initials(null), null);
  assert.equal(homeDate(new Date(2026, 11, 15), "en-GB"), "Tuesday 15 December");
});

test("selection labels, ID target and other academies", () => {
  assert.equal(selectionLabel(ALL_ACADEMIES, academies), "All academies");
  assert.equal(selectionLabel(academySelection(B), academies), "Atlas English");
  assert.equal(selectionLabel(null, academies), null);
  assert.deepEqual(idTarget(academySelection(B), academies), { academyId: B }, "the selected academy's ID, kept while suspended");
  assert.deepEqual(idTarget(ALL_ACADEMIES, academies), { academyId: null }, "the first available ID in All academies");
  assert.equal(idTarget(academySelection("00000000-0000-4000-8000-000000000000"), academies), null);
  assert.equal(idTarget(ALL_ACADEMIES, []), null);
  const noYear = [academy(A, "Newton", "no_current_year"), academy(B, "Atlas English", "not_started")];
  assert.equal(idTarget(academySelection(A), noYear), null, "no current-year record has no ID");
  assert.deepEqual(idTarget(academySelection(B), noYear), { academyId: B }, "registered before teaching starts keeps the ID");
  assert.deepEqual(idTarget(ALL_ACADEMIES, noYear), { academyId: null });
  assert.equal(idTarget(ALL_ACADEMIES, [noYear[0]!]), null);
  assert.deepEqual(otherAcademies(academySelection(A), academies).map((item) => item.id), [B]);
  assert.deepEqual(otherAcademies(ALL_ACADEMIES, academies), []);
  assert.ok(sameSelection(ALL_ACADEMIES, { kind: "all" }));
  assert.ok(!sameSelection(academySelection(A), academySelection(B)));
  assert.equal(accessLabel("active"), null);
  assert.equal(accessLabel("not_started"), "Registered");
  assert.equal(accessLabel("suspended"), "Online access suspended");
});

test("content sections follow access; tabs appear only for bound destinations", () => {
  assert.deepEqual([...allowedSections(detail("active"))].sort(), ["continueLearning", "records", "today"]);
  assert.deepEqual([...allowedSections(detail("suspended"))], ["records"]);
  assert.equal(allowedSections(detail("not_started")).size, 0);
  assert.equal(allowedSections(detail("no_current_year")).size, 0);
  assert.equal(allowedSections(null).size, 3, "All academies leaves authorization to each section's service");
  assert.equal(hasTabs(null), false);
  assert.equal(hasTabs({}), false);
  assert.deepEqual(shellTabs(null).map((tab) => tab.key), ["home"]);
  const render = () => null;
  assert.equal(hasTabs({ work: render }), true);
  assert.deepEqual(shellTabs({ work: render }).map((tab) => tab.key), ["home", "work"]);
  assert.deepEqual(shellTabs({ work: render, lessons: render }).map((tab) => [tab.title, tab.icon]), [["Home", "home-07"], ["Lessons", "book-open-01"], ["Work", "file-edit"]]);
});

test("the student summary is optional, reloads, and never commits after the account ends", async () => {
  const scope = new AccountScope("user-1");
  const unbound = new StudentSummaryModel(null, scope);
  unbound.load();
  await flush();
  assert.equal(unbound.summary, null);

  const replies = [deferred<StudentSummary | null>(), deferred<StudentSummary | null>()];
  let calls = 0;
  const model = new StudentSummaryModel({ read: () => replies[calls++]!.promise }, scope);
  model.load();
  model.load();
  replies[0]!.resolve({ preferredName: "Old", hasUnread: true });
  replies[1]!.resolve({ preferredName: "Maya", hasUnread: false });
  await flush();
  assert.deepEqual(model.summary, { preferredName: "Maya", hasUnread: false }, "only the latest read commits");

  const failing = new StudentSummaryModel({ read: () => Promise.reject(new Error("offline")) }, scope);
  failing.load();
  await flush();
  assert.equal(failing.summary, null);

  const gate = deferred<StudentSummary | null>();
  const ending = new StudentSummaryModel({ read: () => gate.promise }, scope);
  ending.load();
  scope.end();
  gate.resolve({ preferredName: "Someone else", hasUnread: true });
  await flush();
  assert.equal(ending.summary, null);
});

test("local date scheduling handles DST, midnight rollovers, foreground transitions, and cleanup", () => {
  const previousTz = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    assert.equal(msUntilNextLocalMidnight(new Date(2026, 2, 8, 0, 0, 0, 0)), 23 * 60 * 60 * 1000);
    assert.equal(msUntilNextLocalMidnight(new Date(2026, 10, 1, 0, 0, 0, 0)), 25 * 60 * 60 * 1000);
    assert.equal(msUntilNextLocalMidnight(new Date(2026, 11, 15, 23, 59, 59, 500)), 500);
  } finally {
    if (previousTz === undefined) delete process.env.TZ;
    else process.env.TZ = previousTz;
  }

  let current = new Date(2026, 11, 15, 22, 0, 0, 0);
  let nextTimerId = 1;
  const timers = new Map<number, { fn: () => void; ms: number }>();
  const cleared: number[] = [];
  let foregroundHandler: (() => void) | null = null;
  let unsubscribed = false;
  const updates: Date[] = [];

  const stop = watchLocalDate(current, (date) => updates.push(date), {
    now: () => current,
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout: (id) => {
      const num = id as unknown as number;
      if (timers.delete(num)) cleared.push(num);
    },
    subscribeForeground: (onForeground) => {
      foregroundHandler = onForeground;
      return () => {
        unsubscribed = true;
      };
    },
  });

  assert.equal(updates.length, 0);
  assert.equal(timers.size, 1);
  assert.equal(timers.get(1)?.ms, 2 * 60 * 60 * 1000);

  // Early timer wakeup before midnight does not emit and reschedules for the remaining time.
  current = new Date(2026, 11, 15, 23, 59, 59, 999);
  const firstTimer = timers.get(1)!;
  timers.delete(1);
  firstTimer.fn();
  assert.equal(updates.length, 0);
  assert.equal(timers.get(2)?.ms, 1);

  // Midnight rollover emits once and schedules the next midnight.
  current = new Date(2026, 11, 16, 0, 0, 0, 0);
  const secondTimer = timers.get(2)!;
  timers.delete(2);
  secondTimer.fn();
  assert.equal(updates.length, 1);
  assert.equal(updates[0]!.getDate(), 16);
  assert.equal(timers.get(3)?.ms, 24 * 60 * 60 * 1000);

  // Foreground on the same day reschedules without emitting.
  current = new Date(2026, 11, 16, 14, 0, 0, 0);
  foregroundHandler!();
  assert.equal(updates.length, 1);
  assert.deepEqual(cleared, [3]);
  assert.equal(timers.get(4)?.ms, 10 * 60 * 60 * 1000);

  // Foreground on a new day emits and reschedules.
  current = new Date(2026, 11, 17, 8, 30, 0, 0);
  foregroundHandler!();
  assert.equal(updates.length, 2);
  assert.equal(updates[1]!.getDate(), 17);
  assert.deepEqual(cleared, [3, 4]);
  assert.equal(timers.get(5)?.ms, 15.5 * 60 * 60 * 1000);

  // Dispose clears active timer and listener and ignores late callbacks.
  const staleTimer = timers.get(5)!;
  stop();
  assert.equal(unsubscribed, true);
  assert.equal(timers.size, 0);
  current = new Date(2026, 11, 18, 9, 0, 0, 0);
  staleTimer.fn();
  foregroundHandler!();
  assert.equal(updates.length, 2);
});
