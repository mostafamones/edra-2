import assert from "node:assert/strict";
import { test } from "node:test";

import type { PublishedResult } from "../../api/results.ts";
import { AccountScope } from "../../core/scope.ts";
import { createPreviewResults } from "../../dev/previewResults.ts";
import { PREVIEW_ACADEMY_ID, PREVIEW_OTHER_ID } from "../../dev/previewStudentHome.ts";
import { chartData, chartSegments, initialPlotWidth } from "./present.ts";

function mark(day: number, percentage: number): PublishedResult {
  const date = `2026-12-${String(day).padStart(2, "0")}`;
  return {
    id: String(day), academyId: PREVIEW_ACADEMY_ID, kind: "exam", title: "Exam", date, status: "published", percentage,
    submittedAt: null, total: String(percentage), maxScore: "100", feedback: null, publishedAt: `${date}T10:00:00Z`,
    correctedAt: day === 2 ? "2026-12-15T10:00:00Z" : null, openWork: false, review: "unavailable",
  };
}

test("plot proportions reflect the real publication dates, regardless of corrections", () => {
  const { points, ticks } = chartData([mark(10, 89), mark(1, 76), mark(2, 91)], 90, 100);
  assert.deepEqual(ticks, [100, 80, 60]);
  assert.deepEqual(points.map(({ x, date }) => [x, date]), [[0, "2026-12-01"], [10, "2026-12-02"], [90, "2026-12-10"]]);
  const segments = chartSegments(points);
  assert.deepEqual(segments[0]?.from, points[0]);
  assert.equal(segments.at(-1)?.to.y, points[2]?.y);
  assert(segments.every(({ from, to }) => from.x <= to.x && to.y >= 22.5 && to.y <= 60));
});

test("the plot handles a single result and multiple results with the same timestamp", () => {
  const single = chartData([mark(2, 0)], 80, 100);
  assert.equal(single.points[0]?.x, 40);
  assert.deepEqual(chartSegments(single.points), []);
  const same = chartData([mark(2, 1), mark(2, 9)], 80, 100);
  assert.deepEqual(same.points.map(({ x }) => x), [40, 40]);
  assert.equal(chartSegments(same.points).length, 1);
});

test("the plot draws before layout from the window width and keeps its points inside the plot", () => {
  // Pixel 411dp window, 16dp screen insets, 35dp axis, 2dp gap.
  const width = initialPlotWidth(411, 35, 16, 2);
  assert.equal(width, 342);
  const { points } = chartData([mark(1, 80), mark(10, 90)], width - 10, 116);
  assert(points.every(({ x }) => x >= 0 && x <= width - 10));
  assert.equal(initialPlotWidth(40, 35, 16, 2), 0);
});

test("preview filters sample results, retains published totals during suspension and removes protected state", async () => {
  const service = createPreviewResults(() => [[PREVIEW_ACADEMY_ID, "suspended"], [PREVIEW_OTHER_ID, "active"]]);
  const scope = new AccountScope("preview-student");
  const all = await service.read({ scope, academyId: null, period: "30_days", kind: null });
  const restricted = all.items.filter((item) => item.academyId === PREVIEW_ACADEMY_ID);
  assert(restricted.length > 0);
  assert(restricted.every((item) => item.status === "published" && !item.openWork && item.submittedAt === null));
  assert(all.items.some((item) => item.academyId === PREVIEW_OTHER_ID && item.openWork));
  const exams = await service.read({ scope, academyId: PREVIEW_ACADEMY_ID, period: "90_days", kind: "exam" });
  assert(exams.items.every((item) => item.academyId === PREVIEW_ACADEMY_ID && item.kind === "exam" && item.review === "unavailable"));
  assert.equal(exams.summary.count, exams.items.length);
});
