import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({ academies: vi.fn(), curriculum: vi.fn(), artwork: vi.fn(async () => ({ academy: null })) }));
vi.mock("@/modules/students/server", () => ({ listMyStudentAcademies: mocks.academies }));
vi.mock("@/modules/content/server", () => ({ readLessonCurriculum: mocks.curriculum, readCurriculumArtwork: mocks.artwork }));
vi.mock("@/modules/assignments/server", () => ({}));
vi.mock("@/modules/exams/server", () => ({}));
import { readMyCurriculum, readMyLessons } from "./data";

const north = { id: "n", slug: "north", name: "North", access: "active" }, south = { id: "s", slug: "south", name: "South", access: "active" };
const paused = { id: "p", slug: "paused", name: "Paused", access: "suspended" };
const page = { lessons: [], total: 0, hasMore: false, resume: null, spotlight: null };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.academies.mockResolvedValue([north, south, paused]);
});

it("reads each academy separately, so one failure leaves the others and suspension is not a failure", async () => {
  mocks.curriculum.mockImplementation(async ({ academyId }: { academyId: string }) => { if (academyId === "s") throw new Error("down"); return page; });
  const groups = await readMyCurriculum(undefined, "ratio", true);
  expect(groups.map(({ academy, curriculum, failed }) => [academy.slug, !!curriculum, failed])).toEqual([["north", true, false], ["south", false, true], ["paused", false, false]]);
  expect(mocks.curriculum).toHaveBeenCalledWith({ academyId: "n", scope: "all", search: "ratio", page: 0 });
  expect(mocks.curriculum).not.toHaveBeenCalledWith(expect.objectContaining({ academyId: "p" }));
});

it("narrows to the selected academy and its page in My lessons", async () => {
  mocks.curriculum.mockResolvedValue(page);
  const groups = await readMyCurriculum({ slug: "south", page: 3 }, "", false);
  expect(groups.map(({ academy }) => academy.slug)).toEqual(["south"]);
  expect(mocks.curriculum).toHaveBeenCalledWith({ academyId: "s", scope: "mine", search: "", page: 2 });
});

it("continues and opens paths in the one academy with the newest resume and the best spotlight", async () => {
  const reads: Record<string, object> = {
    n: { ...page, resume: { id: "older", at: "2026-12-01T10:00:00Z", expand: ["n-unit"] }, spotlight: { upcoming: false, at: "2026-12-06T10:00:00Z", expand: ["n-new"] } },
    s: { ...page, resume: { id: "newer", at: "2026-12-05T10:00:00Z", expand: ["s-unit"] }, spotlight: { upcoming: true, at: "2026-12-09T10:00:00Z", expand: ["s-soon"] } },
  };
  mocks.curriculum.mockImplementation(async ({ academyId }: { academyId: string }) => reads[academyId]);
  const groups = await readMyCurriculum(undefined, "", true);
  expect(groups.map(({ curriculum }) => curriculum && [curriculum.resumeId, curriculum.expand])).toEqual([[null, []], ["newer", ["s-unit", "s-soon"]], null]);
});

it("reads every page of held lessons for Home and no Show all previews", async () => {
  const lesson = (id: string) => ({ id, title: id, path: [], publishedAt: "2026-12-01T10:00:00Z", access: { status: "active", expiresAt: null, grantId: null }, blocker: null, upcoming: null });
  mocks.academies.mockResolvedValue([north]);
  mocks.curriculum.mockImplementation(async ({ page: index }: { page: number }) => ({ ...page, lessons: [lesson(`l${index}`)], hasMore: index < 2 }));
  const [group] = await readMyLessons(undefined);
  expect(group.items?.map(({ id }) => id)).toEqual(["l0", "l1", "l2"]);
  expect(mocks.curriculum.mock.calls.map(([input]) => input)).toEqual([0, 1, 2].map(index => ({ academyId: "n", page: index, search: "", scope: "mine" })));
});
