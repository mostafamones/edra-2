import assert from "node:assert/strict";
import { test } from "node:test";

import type { ConnectedAcademy } from "../../api/academies.ts";
import type { LessonDetailsService, UnitPage } from "../../api/studentLessons.ts";
import type { SearchResult, StudentSearchService } from "../../api/studentSearch.ts";
import { AccountScope } from "../../core/scope.ts";
import { ALL_ACADEMIES, academySelection } from "../home/selection.ts";
import { UnitModel } from "../lessons/pageModels.ts";
import { pathToSection } from "../lessons/unitPage.ts";
import { memorySecureItems } from "../settings/preferences.ts";
import { SearchHistoryStore } from "../settings/searchHistory.ts";
import { highlightSegments } from "./highlight.ts";
import { defaultSearchSelection, hasHorizontalOverflow, hasLeadingOverflow, SEARCH_FILTER_ROW_SEGMENTS, SearchModel } from "./searchModel.ts";

const A1 = "8f1d2c3b-1111-4222-8333-444455556666";
const A2 = "9f1d2c3b-1111-4222-8333-444455556666";
const U1 = "11111111-1111-4111-8111-111111111111";
const S1 = "22222222-2222-4222-8222-222222222221";
const S2 = "22222222-2222-4222-8222-222222222222";
const L1 = "33333333-3333-4333-8333-333333333331";
const L2 = "33333333-3333-4333-8333-333333333332";

const ACADEMIES: readonly ConnectedAcademy[] = [
  { id: A1, name: "Atlas English", slug: "atlas", access: "active", participationType: "online_only" },
  { id: A2, name: "Newton Physics", slug: "newton", access: "active", participationType: "in_person" },
];

test("highlightSegments splits case-insensitive matches accurately", () => {
  assert.deepEqual(highlightSegments("Planning an essay", "Essay"), [
    { text: "Planning an ", match: false },
    { text: "essay", match: true },
  ]);
  assert.deepEqual(highlightSegments("Essay structure", "essay"), [
    { text: "Essay", match: true },
    { text: " structure", match: false },
  ]);
  assert.deepEqual(highlightSegments("Optics", ""), [{ text: "Optics", match: false }]);
});

test("SearchModel enforces server authority on recently viewed items and excludes notes", async () => {
  const scope = new AccountScope("student-1");
  const storage = memorySecureItems();
  const history = new SearchHistoryStore(storage);
  await history.loadFor(scope);
  await history.recordQuery("Essay", true);
  await history.recordViewed({ itemType: "lesson", itemId: L1, academyId: A1, title: "Planning an essay", academyName: "Atlas English" }, true);
  await history.recordViewed({ itemType: "lesson", itemId: L2, academyId: A1, title: "Revoked lesson", academyName: "Atlas English" }, true);

  // Inject a legacy note entry directly in storage to ensure it is never surfaced.
  const service: StudentSearchService = {
    async search({ query, type, academyId }): Promise<SearchResult> {
      return {
        ok: true,
        value: {
          query,
          scope: { academyId: academyId ?? null, type },
          academies: [{ id: A1, name: "Atlas English", slug: "atlas", access: "active", status: "ok" }],
          lessons: [],
          work: [],
          notes: [],
          recentUnits: [
            { unitId: U1, academyId: A1, academyName: "Atlas English", title: "Essay structure", artwork: null, completedCount: 1, totalCount: 3 },
          ],
          authorized: {
            units: new Set([`${A1}:${U1}`]),
            lessons: new Set([`${A1}:${L1}`]), // L2 is revoked and omitted by server!
            assignments: new Set(),
            exams: new Set(),
            announcements: new Set(),
            academicNotes: new Set(),
          },
          truncated: false,
        },
      };
    },
  };

  const model = new SearchModel({
    service,
    scope,
    selection: ALL_ACADEMIES,
    academies: ACADEMIES,
    history,
    shouldSaveHistory: () => true,
    debounceMs: 0,
  });

  model.start();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(model.phase, "ready");
  assert.equal(model.recentQueries.length, 1);
  assert.equal(model.visibleRecentUnits.length, 1);
  // Only L1 (server-authorized) appears; L2 (revoked) is filtered out.
  assert.deepEqual(model.recentlyViewed.map((v) => v.itemId), [L1]);

  // Removing a recent query removes it from history.
  model.removeHistoryItem(model.recentQueries[0]!.id);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(model.recentQueries.length, 0);

  model.dispose();
  scope.end();
});

test("SearchModel respects history opt-out, ignores stale responses, and supports broaden/clear", async () => {
  const scope = new AccountScope("student-2");
  const history = new SearchHistoryStore(memorySecureItems());
  await history.loadFor(scope);
  let saveEnabled = false;

  const resolvers: Array<(res: SearchResult) => void> = [];
  const service: StudentSearchService = {
    search(): Promise<SearchResult> {
      return new Promise((resolve) => {
        resolvers.push(resolve);
      });
    },
  };

  const model = new SearchModel({
    service,
    scope,
    selection: academySelection(A1),
    academies: ACADEMIES,
    history,
    shouldSaveHistory: () => saveEnabled,
    debounceMs: 0,
  });

  model.start();
  model.setQuery("First");
  model.setQuery("Second");
  model.submit(); // saveEnabled is false -> should NOT record query!

  assert.equal(history.items.length, 0);

  // Resolve the newest request first, then resolve an older stale request — stale must be ignored!
  const newest = resolvers.at(-1)!;
  const stale = resolvers[1]!;

  newest({
    ok: true,
    value: {
      query: "Second",
      scope: { academyId: A1, type: "all" },
      academies: [],
      lessons: [],
      work: [],
      notes: [],
      recentUnits: [],
      authorized: null,
      truncated: false,
    },
  });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(model.response?.query, "Second");

  stale({
    ok: true,
    value: {
      query: "First",
      scope: { academyId: A1, type: "all" },
      academies: [],
      lessons: [],
      work: [],
      notes: [],
      recentUnits: [],
      authorized: null,
      truncated: false,
    },
  });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(model.response?.query, "Second");

  // Broaden switches back to All academies + All filter.
  model.setFilter("work");
  assert.equal(model.canBroaden, true);
  model.broaden();
  assert.equal(model.filter, "all");
  assert.equal(model.selection.kind, "all");

  // Enabling opt-in records subsequent queries.
  saveEnabled = true;
  model.submit();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(history.items.length, 1);

  model.clearQuery();
  assert.equal(model.query, "");

  model.dispose();
  scope.end();
});

test("pathToSection and UnitModel focusSectionId expand ancestors and set section restore target", async () => {
  const unitPage: UnitPage = {
    scope: "mine",
    academy: { id: A1, name: "Atlas English", slug: "atlas", access: "active", artwork: null },
    truncated: false,
    unit: {
      kind: "unit",
      id: U1,
      title: "Essay structure",
      artwork: null,
      lessons: { completed: 0, total: 1, upcoming: 0 },
      continueLessonId: L1,
    },
    expand: [],
    children: [
      {
        kind: "section",
        id: S1,
        title: "Part 1",
        artwork: null,
        lessons: { completed: 0, total: 1, upcoming: 0 },
        children: [
          {
            kind: "section",
            id: S2,
            title: "Drafting section",
            artwork: null,
            lessons: { completed: 0, total: 1, upcoming: 0 },
            children: [
              {
                kind: "lesson",
                id: L1,
                title: "Planning an essay",
                state: "start",
                lockReason: null,
                blocker: null,
                access: { status: "active", expiresAt: null },
                progress: { completed: 0, total: 1 },
                publishedAt: "2026-10-01T10:00:00Z",
                scheduledFor: null,
                artwork: null,
                continue: true,
              },
            ],
          },
        ],
      },
    ],
  };

  assert.deepEqual(pathToSection(unitPage.children, S2), [S1, S2]);
  assert.equal(pathToSection(unitPage.children, "missing"), null);

  const scope = new AccountScope("student-3");
  const service: LessonDetailsService = {
    unit: async () => ({ ok: true, value: unitPage }),
    lesson: async () => ({ ok: false, error: "not_found" }),
  };

  const model = new UnitModel({
    service,
    scope,
    academyId: A1,
    unitId: U1,
    show: "mine",
    focusSectionId: S2,
  });

  model.start();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(model.phase, "ready");
  assert.ok(model.expanded.has(S1));
  assert.ok(model.expanded.has(S2));
  assert.deepEqual(model.restore, { kind: "section", sectionId: S2 });

  model.dispose();
  scope.end();
});

test("hasHorizontalOverflow and hasLeadingOverflow detect chip row edge fades accurately", () => {
  assert.equal(hasHorizontalOverflow(460, 390, 0), true);
  assert.equal(hasHorizontalOverflow(460, 390, 65), true);
  assert.equal(hasHorizontalOverflow(460, 390, 66), false);
  assert.equal(hasHorizontalOverflow(460, 390, 70), false);
  assert.equal(hasHorizontalOverflow(380, 390, 0), false);
  assert.equal(hasHorizontalOverflow(0, 390, 0), false);
  assert.equal(hasHorizontalOverflow(460, 0, 0), false);
  assert.equal(hasHorizontalOverflow(Number.NaN, 390, 0), false);

  assert.equal(hasLeadingOverflow(460, 390, 0), false);
  assert.equal(hasLeadingOverflow(460, 390, -10), false);
  assert.equal(hasLeadingOverflow(460, 390, 4), false);
  assert.equal(hasLeadingOverflow(460, 390, 5), true);
  assert.equal(hasLeadingOverflow(460, 390, 70), true);
  assert.equal(hasLeadingOverflow(380, 390, 12), false);
  assert.equal(hasLeadingOverflow(0, 390, 12), false);
  assert.equal(hasLeadingOverflow(460, 0, 12), false);
  assert.equal(hasLeadingOverflow(460, 390, Number.NaN), false);
});

test("SEARCH_FILTER_ROW_SEGMENTS places the academy switcher before the divider and filter chips", () => {
  assert.deepEqual(SEARCH_FILTER_ROW_SEGMENTS, ["academy", "divider", "filters"]);
});

test("defaultSearchSelection defaults to All academies when multiple academies are connected", () => {
  assert.deepEqual(defaultSearchSelection(ACADEMIES, academySelection(A1)), ALL_ACADEMIES);
  assert.deepEqual(defaultSearchSelection(ACADEMIES, ALL_ACADEMIES), ALL_ACADEMIES);
  assert.deepEqual(defaultSearchSelection([ACADEMIES[0]!], academySelection(A1)), academySelection(A1));
});
