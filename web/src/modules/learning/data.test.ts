import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({ academies: vi.fn(), curriculum: vi.fn() }));
vi.mock("@/modules/students/server", () => ({ listMyStudentAcademies: mocks.academies }));
vi.mock("@/modules/content/server", () => ({ readLessonCurriculum: mocks.curriculum, readLearningList: vi.fn() }));
vi.mock("@/modules/assignments/server", () => ({}));
vi.mock("@/modules/exams/server", () => ({}));
import { readMyCurriculum } from "./data";

const north = { id: "n", slug: "north", name: "North", access: "active" }, south = { id: "s", slug: "south", name: "South", access: "active" };
const paused = { id: "p", slug: "paused", name: "Paused", access: "suspended" };
const page = { lessons: [], total: 0, hasMore: false, resumeId: null, expand: [] };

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
