import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { PREVIEW_ACADEMIES } from "./previewJoin.ts";
import { PreviewLessonsService } from "./previewLessons.ts";

const scope = new AccountScope("preview-test");
const A = PREVIEW_ACADEMIES.academy.id;
const UNIT = "00000000-0000-4000-8000-000000000101";
const CONTINUE = "00000000-0000-4000-8000-000000000120";

test("the preview unit matches its library summary and opens the Continue path", async () => {
  const service = new PreviewLessonsService("lessonsMany");
  const unit = await service.unit({ scope, academyId: A, unitId: UNIT, show: "mine" });
  assert.ok(unit.ok);
  const lessons = JSON.stringify(unit.value.children).match(/"kind":"lesson"/g)?.length;
  assert.equal(lessons, unit.value.unit.lessons.total);
  assert.equal(unit.value.unit.continueLessonId, CONTINUE);
  const all = await service.unit({ scope, academyId: A, unitId: UNIT, show: "all" });
  assert.ok(all.ok && all.value.unit.lessons.upcoming === 1 && all.value.expand.length === 1);
});

test("preview lessons have detail and a Next lesson; upcoming lessons answer not found", async () => {
  const service = new PreviewLessonsService("lessonsMany");
  const lesson = await service.lesson({ scope, academyId: A, lessonId: CONTINUE });
  assert.ok(lesson.ok);
  assert.equal(lesson.value.lesson.state, "resume");
  assert.equal(lesson.value.place.path.length, 2);
  assert.ok(lesson.value.place.next);
  const upcoming = await service.lesson({ scope, academyId: A, lessonId: "00000000-0000-4000-8000-000000000129" });
  assert.deepEqual(upcoming, { ok: false, error: "not_found" });
});

test("the failures scenario fails a unit once and refuses revoked and access-locked lessons", async () => {
  const service = new PreviewLessonsService("lessonsPageErrors");
  assert.deepEqual(await service.unit({ scope, academyId: A, unitId: UNIT, show: "mine" }), { ok: false, error: "network" });
  assert.ok((await service.unit({ scope, academyId: A, unitId: UNIT, show: "mine" })).ok);
  const locked = await service.lesson({ scope, academyId: A, lessonId: "00000000-0000-4000-8000-000000000126" });
  assert.deepEqual(locked, { ok: false, error: "not_found" });
});

test("the integrated preview rereads the same lesson after spending an extension", async () => {
  const service = new PreviewLessonsService("lessonsMany");
  const target = { scope, academyId: A, lessonId: "00000000-0000-4000-8000-000000000127" };
  const before = await service.lesson(target);
  assert.ok(before.ok && before.value.lesson.state === "expired");
  const request = { ...target, key: service.access.newKey() };
  const result = await service.access.extend(request);
  assert.ok(result.ok);
  assert.deepEqual(await service.access.extend(request), result);
  const after = await service.lesson(target);
  assert.ok(after.ok && after.value.lesson.access.status === "active");
  assert.equal(after.value.lesson.access.expiresAt, result.grant.expiresAt);
  const unit = await service.unit({ scope, academyId: A, unitId: UNIT, show: "mine" });
  assert.ok(unit.ok);
  const section = unit.value.children.find((node) => node.kind === "section" && node.children.some((row) => row.id === target.lessonId));
  assert.ok(section?.kind === "section");
  const row = section.children.find((node) => node.id === target.lessonId);
  assert.ok(row?.kind === "lesson" && row.state === "start");
  assert.deepEqual(row.access, after.value.lesson.access);
});
