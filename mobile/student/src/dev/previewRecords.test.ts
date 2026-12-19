import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { classTarget } from "../features/records/navigation.ts";
import { createPreviewAttendance } from "./previewAttendance.ts";
import { PreviewExams } from "./previewExams.ts";
import { PreviewJoinService } from "./previewJoin.ts";
import { PreviewLessonsService, academiesScenario } from "./previewLessons.ts";
import { createPreviewResults } from "./previewResults.ts";
import { PreviewStudentHomeService, PREVIEW_ACADEMY_ID } from "./previewStudentHome.ts";
import { PreviewWork } from "./previewWork.ts";

test("the Lessons preview Home class resolves in Attendance and a history lesson resolves in Lessons", async () => {
  const scenario = academiesScenario("lessonsOne");
  const join = new PreviewJoinService(scenario);
  const scope = new AccountScope("preview-student");
  const academyId = PREVIEW_ACADEMY_ID;
  const home = await new PreviewStudentHomeService(scenario, () => join.academies.snapshot()).read({ scope, academyId });
  assert.ok(home.ok && home.value.nextClass);
  const target = classTarget(home.value.nextClass);
  assert.ok(target);
  const attendance = createPreviewAttendance();
  const upcoming = await attendance.detail({ scope, ...target });
  assert.ok(upcoming.ok && upcoming.value.state === "planned");
  assert.equal(upcoming.value.title, home.value.nextClass.title);

  const history = await attendance.history({ scope, academyId, period: "30_days" });
  assert.ok(history.ok && history.value.items.length > 0);
  const detail = await attendance.detail({ scope, academyId, sessionId: history.value.items[0]!.sessionId, scheduleId: null });
  assert.ok(detail.ok);
  const material = detail.value.materials.find((item) => item.lesson !== null)?.lesson;
  assert.ok(material);
  const lesson = await new PreviewLessonsService("lessonsOne").lesson({ scope, academyId, lessonId: material.id });
  assert.ok(lesson.ok);
  assert.equal(lesson.value.lesson.title, material.title);
});

test("linked preview results open the same submitted Work and suspension keeps only official records", async () => {
  const scope = new AccountScope("preview-student");
  const scenario = academiesScenario("lessonsMany");
  const join = new PreviewJoinService(scenario);
  const results = createPreviewResults(() => join.academies.snapshot());
  const filters = { scope, academyId: null, period: "30_days", kind: null } as const;
  const list = await results.read(filters);
  assert.equal(list.academies.length, 2);
  const links = list.items.filter((item) => item.openWork);
  assert.ok(links.some((item) => item.kind === "exam"));
  assert.ok(links.some((item) => item.kind === "assignment"));
  const exams = new PreviewExams();
  const work = new PreviewWork(exams);
  for (const { id, kind, academyId, title } of links) {
    if (kind === "exam") {
      const exam = await exams.overview({ scope, academyId, examId: id });
      assert.ok(exam.submission);
      assert.equal(exam.title, title);
    } else {
      const assignment = await work.detail({ scope, academyId, assignmentId: id, signal: scope.signal });
      assert.ok(assignment.receipt);
      assert.equal(assignment.title, title);
    }
  }
  const suspended = new PreviewJoinService(academiesScenario("lessonsSuspended"));
  const official = await createPreviewResults(() => suspended.academies.snapshot()).read({ ...filters, academyId: PREVIEW_ACADEMY_ID });
  assert.equal(official.academies[0]?.access, "suspended");
  assert.ok(official.items.length > 0);
  assert.ok(official.items.every((item) => item.status === "published" && !item.openWork));
});
