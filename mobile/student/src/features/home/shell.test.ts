import assert from "node:assert/strict";
import { test } from "node:test";

import type { AcademyDetail, ConnectedAcademy } from "../../api/academies.ts";
import { AccountScope } from "../../core/scope.ts";
import { deferred, flush } from "../registration/testSupport.ts";
import { StudentSummaryModel, allowedSections, hasTabs, shellTabs, type StudentSummary } from "./seams.ts";
import { ALL_ACADEMIES, academySelection, accessLabel, greeting, homeDate, idTarget, initials, otherAcademies, sameSelection, selectionLabel } from "./selection.ts";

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
  assert.equal(idTarget(academySelection(B), academies), B, "the selected academy's ID");
  assert.equal(idTarget(ALL_ACADEMIES, academies), A, "the first available academy in All academies");
  assert.equal(idTarget(academySelection("00000000-0000-4000-8000-000000000000"), academies), null);
  assert.equal(idTarget(ALL_ACADEMIES, []), null);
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
