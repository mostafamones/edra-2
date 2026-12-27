import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({ academies: vi.fn(), curriculum: vi.fn(), artwork: vi.fn() }));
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
  mocks.artwork.mockResolvedValue({ academy: null });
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

const lesson = (id: string) => ({ id, title: id, path: [], publishedAt: "2026-12-01T10:00:00Z", access: { status: "active", expiresAt: null, grantId: null }, blocker: null, upcoming: null });

const own = { artwork: "own", color: null };
const section = { artwork: "section", color: null };
const banner = { artwork: "banner", color: null };
const preview = { id: "soon", upcoming: { scheduledFor: "2030-01-01T00:00:00Z" } };

it.each([{ lessons: [] }, { lessons: [preview] }])("skips artwork when Home has no visible lessons ($lessons)", async ({ lessons }) => {
  mocks.academies.mockResolvedValue([north]);
  mocks.curriculum.mockResolvedValue({ ...page, lessons });
  const [group] = await readMyLessons(undefined);
  expect(group.items).toEqual([]);
  expect(mocks.curriculum).toHaveBeenCalledTimes(1);
  expect(mocks.artwork).not.toHaveBeenCalled();
});

it("keeps lesson and inherited artwork across pages without fetching a banner for a preview", async () => {
  mocks.academies.mockResolvedValue([north]);
  mocks.curriculum.mockResolvedValueOnce({ ...page, lessons: [{ ...lesson("first"), artworks: [own, section] }], hasMore: true })
    .mockResolvedValueOnce({ ...page, lessons: [preview, { ...lesson("second"), artworks: [section] }] });
  const [group] = await readMyLessons(undefined);
  expect(group.items).toMatchObject([{ id: "first", artworks: [own, section] }, { id: "second", artworks: [section] }]);
  expect(mocks.curriculum).toHaveBeenCalledTimes(2);
  expect(mocks.artwork).not.toHaveBeenCalled();
});

it("reads a banner once for just the academy with missing artwork on a later page", async () => {
  mocks.academies.mockResolvedValue([north, south]);
  mocks.artwork.mockResolvedValueOnce({ academy: banner });
  mocks.curriculum.mockImplementation(async ({ academyId, page: index }) => {
    if (index === 1) return { ...page, lessons: [lesson("missing"), { ...lesson("empty"), artworks: [] }] };
    return { ...page, lessons: [{ ...lesson(academyId), artworks: [own] }], hasMore: academyId === north.id };
  });
  const [first, second] = await readMyLessons(undefined);
  expect(mocks.curriculum).toHaveBeenCalledTimes(3);
  expect(mocks.curriculum.mock.calls.map(([input]) => input)).toEqual(expect.arrayContaining([
    { academyId: "n", page: 0, search: "", scope: "mine" },
    { academyId: "s", page: 0, search: "", scope: "mine" },
    { academyId: "n", page: 1, search: "", scope: "mine" },
  ]));
  expect(mocks.artwork).toHaveBeenCalledExactlyOnceWith({ academyId: north.id, scope: "mine" });
  expect(first.items).toMatchObject([{ id: "n", artworks: [own] }, { id: "missing", academyArtwork: banner }, { id: "empty", academyArtwork: banner }]);
  expect(second.items).toMatchObject([{ id: "s", artworks: [own], academyArtwork: null }]);
});

it("keeps lessons when artwork fails and isolates curriculum failures", async () => {
  mocks.academies.mockResolvedValue([north, south]);
  mocks.curriculum.mockRejectedValueOnce(new Error("curriculum")).mockResolvedValueOnce({ ...page, lessons: [lesson("held")] });
  mocks.artwork.mockRejectedValueOnce(new Error("artwork"));
  const [first, second] = await readMyLessons(undefined);
  expect(first.items).toBeNull();
  expect(second.items).toEqual([{ ...lesson("held"), academyArtwork: null }]);
  expect(mocks.artwork).toHaveBeenCalledExactlyOnceWith({ academyId: south.id, scope: "mine" });
});
