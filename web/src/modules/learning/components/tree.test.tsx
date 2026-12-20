// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { LearningLessonsData } from "../server";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("@/lib/navigation", () => ({ useRouter: () => ({ push: nav.push }), usePathname: () => "/lessons", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/shared/link", () => ({ default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a> }));
vi.mock("./academy-filter", () => ({ AcademyFilter: () => null }));

import { LessonTree } from "./tree";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const unit = { id: id(100), name: "Unit 1" }, closed = { id: id(101), name: "Unit 2" };
const access = { status: "active" as const, expiresAt: null, grantId: id(900) };
const published = (n: number, title: string, path = [unit], extra = {}) => ({ id: id(n), title, path, artworks: [], publishedAt: "2026-12-01T10:00:00Z", access, progress: { items: [], completed: 1, total: 3 }, blocker: null, upcoming: null, ...extra });
const academy = (n: number, name: string) => ({ id: id(n), slug: name.toLowerCase(), name });

function data(overrides: Partial<LearningLessonsData> = {}): LearningLessonsData {
  return {
    userId: "student", all: true, search: "", scope: undefined, academies: [],
    groups: [
      { academy: academy(1, "North"), failed: false, curriculum: { total: 4, hasMore: false, resume: null, spotlight: null, resumeId: id(1), expand: [unit.id], lessons: [
        published(1, "Fractions"),
        published(2, "Decimals", [unit], { blocker: { lessonId: id(1), title: "Fractions" } }),
        published(3, "Ratios", [closed], { blocker: {} }),
        { id: id(4), title: "Geometry", path: [closed], artworks: [], upcoming: { scheduledFor: "2026-12-08T10:00:00Z" } },
      ] } },
      { academy: academy(2, "South"), failed: true, curriculum: null },
    ],
    ...overrides,
  } as LearningLessonsData;
}

beforeEach(() => sessionStorage.clear());
afterEach(() => { cleanup(); nav.push.mockReset(); });

it("opens the resume path, keeps other sections collapsed and names a failed academy separately", () => {
  render(<LessonTree data={data()} />);
  expect(screen.getAllByRole("link", { name: "Fractions" })[0].getAttribute("href")).toContain("/north/lessons/");
  expect(screen.getByText("Continue")).toBeTruthy();
  expect(screen.queryByText("Ratios")).toBeNull();
  expect(screen.getByText("Could not load South.")).toBeTruthy();
});

it("expands a collapsed section and remembers it for the same view", () => {
  render(<LessonTree data={data()} />);
  fireEvent.click(screen.getByRole("button", { name: /Unit 2/ }));
  expect(screen.getByText("Ratios")).toBeTruthy();
  cleanup();
  render(<LessonTree data={data()} />);
  expect(screen.getByText("Ratios")).toBeTruthy();
});

it("links a visible blocker, keeps a hidden one generic and gives upcoming lessons no actions", () => {
  render(<LessonTree data={data({ search: "a" })} />);
  expect(screen.getAllByText(/Finish/, { selector: "p" })[0].querySelector("a")?.getAttribute("href")).toContain(id(1));
  expect(screen.getByText("Finish the earlier lessons first")).toBeTruthy();
  expect(screen.getAllByText("Locked")).toHaveLength(2);
  expect(screen.queryByRole("link", { name: /Geometry/ })).toBeNull();
  expect(screen.getByText(/^Upcoming · /)).toBeTruthy();
});

it("toggles Show all and searches through the URL", () => {
  render(<LessonTree data={data()} />);
  fireEvent.click(screen.getByRole("switch"));
  expect(nav.push).toHaveBeenLastCalledWith("/lessons");
  fireEvent.change(screen.getByRole("searchbox", { name: "Search lessons" }), { target: { value: "ratio" } });
  fireEvent.submit(screen.getByRole("search"));
  expect(nav.push).toHaveBeenLastCalledWith("/lessons?show=all&q=ratio");
});

it("replaces the tree with an empty state offering Show all", () => {
  render(<LessonTree data={data({ all: false, groups: [{ academy: academy(1, "North"), failed: false, curriculum: { total: 0, hasMore: false, resume: null, spotlight: null, resumeId: null, expand: [], lessons: [] } }] })} />);
  fireEvent.click(screen.getByRole("button", { name: "Show all" }));
  expect(nav.push).toHaveBeenLastCalledWith("/lessons?show=all");
});
