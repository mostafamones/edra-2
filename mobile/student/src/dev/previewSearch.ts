import type { ConnectedAcademy } from "../api/academies.ts";
import type {
  RecentUnitItem,
  SearchLearningItem,
  SearchNoteItem,
  SearchResult,
  SearchWorkItem,
  StudentSearchService,
} from "../api/studentSearch.ts";
import type { AccountScope } from "../core/scope.ts";
import { memorySecureItems } from "../features/settings/preferences.ts";
import { SearchHistoryStore } from "../features/settings/searchHistory.ts";
import type { PreviewSearchScenario } from "./samples.ts";

const A1 = "8f1d2c3b-1111-4222-8333-444455556666";
const A2 = "9f1d2c3b-1111-4222-8333-444455556666";
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "11111111-1111-4111-8111-111111111112";
const S1 = "22222222-2222-4222-8222-222222222221";
const L1 = "33333333-3333-4333-8333-333333333331";
const L2 = "33333333-3333-4333-8333-333333333332";
const L3 = "33333333-3333-4333-8333-333333333333";
const AS1 = "44444444-4444-4444-8444-444444444441";
const EX1 = "55555555-5555-4555-8555-555555555551";

export function previewSearchAcademies(scenario: PreviewSearchScenario): readonly ConnectedAcademy[] {
  return [
    { id: A1, name: "Preview Atlas English", slug: "preview-atlas", access: "active", participationType: "online_only" },
    {
      id: A2,
      name: "Preview Newton Physics",
      slug: "preview-newton",
      access: scenario === "searchRestricted" ? "suspended" : "active",
      participationType: "in_person",
    },
  ];
}

const ALL_LEARNING: readonly SearchLearningItem[] = [
  {
    kind: "unit",
    id: U1,
    academyId: A1,
    academyName: "Preview Atlas English",
    title: "Essay structure",
    artwork: { id: "languages/open-book", color: "#5B21B6" },
    completedCount: 2,
    totalCount: 5,
  },
  {
    kind: "section",
    id: S1,
    unitId: U1,
    unitTitle: "Essay structure",
    academyId: A1,
    academyName: "Preview Atlas English",
    title: "Essay drafting section",
    artwork: { id: "languages/open-book", color: "#5B21B6" },
  },
  {
    kind: "lesson",
    id: L1,
    academyId: A1,
    academyName: "Preview Atlas English",
    title: "Planning an essay",
    unitId: U1,
    unitTitle: "Essay structure",
    sectionId: S1,
    sectionTitle: "Essay drafting section",
    state: "resume",
    lockReason: null,
    openable: true,
    artwork: { id: "languages/open-book", color: "#5B21B6" },
  },
  {
    kind: "unit",
    id: U2,
    academyId: A2,
    academyName: "Preview Newton Physics",
    title: "Uniform circular motion",
    artwork: { id: "physics/orbit", color: "#0F766E" },
    completedCount: 3,
    totalCount: 6,
  },
  {
    kind: "lesson",
    id: L2,
    academyId: A2,
    academyName: "Preview Newton Physics",
    title: "Centripetal acceleration",
    unitId: U2,
    unitTitle: "Uniform circular motion",
    sectionId: null,
    sectionTitle: null,
    state: "start",
    lockReason: null,
    openable: true,
    artwork: { id: "physics/orbit", color: "#0F766E" },
  },
];

const ALL_WORK: readonly SearchWorkItem[] = [
  {
    kind: "assignment",
    id: AS1,
    academyId: A1,
    academyName: "Preview Atlas English",
    title: "Essay planning",
    dueAt: "2026-12-22T18:00:00Z",
    submitted: false,
    blockedReason: null,
    lessonTitle: "Planning an essay",
  },
  {
    kind: "exam",
    id: EX1,
    academyId: A2,
    academyName: "Preview Newton Physics",
    title: "Circular motion midterm",
    opensAt: "2026-12-23T09:00:00Z",
    closesAt: "2026-12-23T12:00:00Z",
    phase: "open",
    action: "start",
  },
];

const ALL_RECENT_UNITS: readonly RecentUnitItem[] = [
  {
    unitId: U1,
    academyId: A1,
    academyName: "Preview Atlas English",
    title: "Essay structure",
    artwork: { id: "languages/open-book", color: "#5B21B6" },
    completedCount: 2,
    totalCount: 5,
  },
  {
    unitId: U2,
    academyId: A2,
    academyName: "Preview Newton Physics",
    title: "Uniform circular motion",
    artwork: { id: "physics/orbit", color: "#0F766E" },
    completedCount: 3,
    totalCount: 6,
  },
];

export async function seedPreviewSearchHistory(history: SearchHistoryStore): Promise<void> {
  await history.recordQuery("Essay", true);
  await history.recordQuery("Circular motion", true);
  await history.recordViewed(
    {
      itemType: "lesson",
      itemId: L1,
      academyId: A1,
      title: "Planning an essay",
      academyName: "Preview Atlas English",
      unitId: U1,
      sectionId: S1,
    },
    true,
  );
  await history.recordViewed(
    {
      itemType: "assignment",
      itemId: AS1,
      academyId: A1,
      title: "Essay planning",
      academyName: "Preview Atlas English",
    },
    true,
  );
}

export function createPreviewSearch(
  scenario: PreviewSearchScenario,
  scope: AccountScope,
  sharedHistory?: SearchHistoryStore,
): {
  service: StudentSearchService;
  history: SearchHistoryStore;
  academies: readonly ConnectedAcademy[];
  initialQuery: string;
} {
  const academies = previewSearchAcademies(scenario);
  const history = sharedHistory ?? new SearchHistoryStore(memorySecureItems());
  if (!sharedHistory) {
    void history.loadFor(scope).then(() => seedPreviewSearchHistory(history));
  }

  let failuresRemaining = scenario === "searchOffline" ? 1 : 0;

  const service: StudentSearchService = {
    async search({ query, type, academyId }): Promise<SearchResult> {
      if (failuresRemaining > 0) {
        failuresRemaining -= 1;
        return { ok: false, error: "network" };
      }

      const activeIds = new Set(
        academies
          .filter((a) => a.access === "active" && (!academyId || a.id === academyId))
          .map((a) => a.id),
      );
      const academyStatuses = academies
        .filter((a) => !academyId || a.id === academyId)
        .map((a) => ({
          id: a.id,
          name: a.name,
          slug: a.slug ?? "",
          access: a.access,
          status: a.access === "active" ? ("ok" as const) : ("unavailable" as const),
        }));

      const q = query.trim();
      const needle = q.toLowerCase();

      const previewNotes: readonly SearchNoteItem[] = [
        {
          kind: "academic_note",
          id: "ffffffff-2222-4222-8222-222222222222",
          academyId: A1,
          academyName: "Preview Atlas English",
          title: "Academic note",
          preview: "Consistent improvement in essay introductions this month.",
          authorName: "Mr. Tarek",
          createdAt: "2026-12-14T16:40:00+02:00",
          updatedAt: null,
          read: false,
        },
      ];

      if (!needle) {
        const recentUnits = ALL_RECENT_UNITS.filter((u) => activeIds.has(u.academyId));
        return {
          ok: true,
          value: {
            query: "",
            scope: { academyId: academyId ?? null, type },
            academies: academyStatuses,
            lessons: [],
            work: [],
            notes: [],
            recentUnits,
            authorized: {
              units: new Set(recentUnits.map((u) => `${u.academyId}:${u.unitId}`)),
              lessons: new Set(
                ALL_LEARNING.filter((i) => i.kind === "lesson" && activeIds.has(i.academyId)).map(
                  (i) => `${i.academyId}:${i.id}`,
                ),
              ),
              assignments: new Set(
                ALL_WORK.filter((i) => i.kind === "assignment" && activeIds.has(i.academyId)).map(
                  (i) => `${i.academyId}:${i.id}`,
                ),
              ),
              exams: new Set(
                ALL_WORK.filter((i) => i.kind === "exam" && activeIds.has(i.academyId)).map(
                  (i) => `${i.academyId}:${i.id}`,
                ),
              ),
              announcements: new Set(),
              academicNotes: new Set(previewNotes.map((n) => `${n.academyId}:${n.id}`)),
            },
            truncated: false,
          },
        };
      }

      const restrictedExtra: SearchLearningItem[] =
        scenario === "searchRestricted"
          ? [
              {
                kind: "lesson",
                id: L3,
                academyId: A1,
                academyName: "Preview Atlas English",
                title: "Essay revision (locked)",
                unitId: U1,
                unitTitle: "Essay structure",
                sectionId: null,
                sectionTitle: null,
                state: "locked",
                lockReason: "access",
                openable: true,
                artwork: null,
              },
            ]
          : [];

      const lessons =
        type === "work" || type === "notes"
          ? []
          : [...ALL_LEARNING, ...restrictedExtra].filter(
              (item) => activeIds.has(item.academyId) && item.title.toLowerCase().includes(needle),
            );
      const work =
        type === "lessons" || type === "notes"
          ? []
          : ALL_WORK.filter(
              (item) => activeIds.has(item.academyId) && item.title.toLowerCase().includes(needle),
            );
      const notes =
        type === "lessons" || type === "work"
          ? []
          : previewNotes.filter(
              (item) =>
                (!academyId || item.academyId === academyId) &&
                `${item.title} ${item.preview} ${item.authorName ?? ""}`.toLowerCase().includes(needle),
            );

      return {
        ok: true,
        value: {
          query: q,
          scope: { academyId: academyId ?? null, type },
          academies: academyStatuses,
          lessons,
          work,
          notes,
          recentUnits: [],
          authorized: null,
          truncated: false,
        },
      };
    },
  };

  const initialQuery =
    scenario === "searchResults" || scenario === "searchRestricted"
      ? "Essay"
      : scenario === "searchEmpty"
        ? "Thermodynamics"
        : "";

  return { service, history, academies, initialQuery };
}
