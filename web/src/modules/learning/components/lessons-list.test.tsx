// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { lessonListParams } from "../params";
import { LessonsList } from "./lessons-list";

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

const push = vi.hoisted(() => vi.fn());
vi.mock("@/lib/navigation", () => ({ usePathname: () => "/lessons", useRouter: () => ({ push }) }));
vi.mock("@/components/shared/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/modules/content/student-cards", () => ({
  COURSE_ROWS: "rows",
  CourseCard: ({ lesson, layout }: { lesson: { title: string }; layout?: "grid" | "list" }) => (
    <span data-layout={layout}>{lesson.title}</span>
  ),
  StoreCard: ({ lesson }: { lesson: { title: string } }) => <span data-store>{lesson.title}</span>,
}));

type Groups = React.ComponentProps<typeof LessonsList>["groups"];
const now = Date.parse("2026-11-06T10:00:00Z");
const groups = [{
  academy: { id: "academy", slug: "academy", name: "Academy" } as Groups[number]["academy"],
  hasMore: false,
  items: [
    { id: "expired", title: "Previously started", access: { status: "expired", expiresAt: "2026-11-05T12:00:00Z", grantId: "grant-1" }, progress: { total: 2, completed: 1, items: [{ itemId: "video", completed: true }] } },
    { id: "completed", title: "Completed with access", access: { status: "active", expiresAt: "2026-11-08T12:00:00Z", grantId: "grant-2" }, progress: { total: 1, completed: 1, items: [{ itemId: "video", completed: true }] } },
    { id: "locked", title: "Available to unlock", access: { status: "locked", expiresAt: null, grantId: null } },
  ].map(lesson => ({ materialCount: 2, publishedAt: "2026-11-03T12:00:00Z", contents: [], field: null, type: null, ...lesson })) as NonNullable<Groups[number]["items"]>,
}];

function open(started: boolean, query = {}, customGroups: Groups = groups) {
  const { search, view, statuses, group } = lessonListParams(query, started);
  render(
    <TooltipProvider>
      <LessonsList started={started} search={search} initialView={view} initialStatuses={statuses} initialGroup={group} groups={customGroups} now={now} />
    </TooltipProvider>,
  );
}

afterEach(cleanup);

it("shows expired and completed courses in My courses by default without including lessons the student hasn't unlocked", () => {
  open(true);
  expect(screen.getByText("Previously started")).toBeTruthy();
  expect(screen.getByText("Completed with access")).toBeTruthy();
  expect(screen.queryByText("Available to unlock")).toBeNull();
});

function listed() {
  return Array.from(document.querySelectorAll("#all-lessons ~ * [data-store]"), (card) => card.textContent);
}

it("shows all eligible releases in Discover as marketplace cards, newest first, including lessons the student already started", () => {
  open(false, {}, [{ ...groups[0], items: groups[0].items!.map((lesson, index) => ({ ...lesson, publishedAt: `2026-11-0${index + 1}T12:00:00Z` })) }]);
  expect(listed()).toEqual(["Available to unlock", "Completed with access", "Previously started"]);
});

it("leads Discover with a Just published row whose View all clears the list's filters", () => {
  open(false, { status: "not_purchased" });
  const row = screen.getByRole("region", { name: "Just published" });
  expect(row.querySelectorAll("[data-store]")).toHaveLength(3);
  expect(listed()).toEqual(["Available to unlock"]);
  Element.prototype.scrollIntoView = vi.fn();
  fireEvent.click(screen.getByRole("button", { name: "View all" }));
  expect(listed()).toHaveLength(3);
});

it("filters Discover by purchase: expired access still counts as purchased", () => {
  open(false, { status: "purchased" });
  expect(listed().sort()).toEqual(["Completed with access", "Previously started"]);
});

it("adds a row per academy only when several academies have courses, linking View all to that academy", () => {
  const other = { ...groups[0], academy: { id: "other", slug: "other", name: "Other" } as Groups[number]["academy"], items: groups[0].items!.map((lesson) => ({ ...lesson, id: `${lesson.id}-2` })) };
  open(false, {}, [groups[0], other]);
  expect(screen.getByRole("region", { name: "Other" })).toBeTruthy();
  expect(screen.getAllByRole("link", { name: "View all" }).map((link) => link.getAttribute("href"))).toEqual(["?show=all&academy=academy#all-lessons", "?show=all&academy=other#all-lessons"]);
  cleanup();
  open(false);
  expect(screen.queryByRole("region", { name: "Academy" })).toBeNull();
});

it("honors explicit status filters and lets the student recover from an empty filtered result", () => {
  open(true, { status: "active" });
  expect(screen.getByText("No matching lessons")).toBeTruthy();
  expect(screen.queryByText("Completed with access")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByText("Previously started")).toBeTruthy();
  expect(screen.getByText("Completed with access")).toBeTruthy();
});

it("groups a selected academy's courses by lesson field in name order, with Unassigned last", () => {
  const algebra = { id: "22222222-2222-4222-8222-222222222222", name: "Algebra" }, calculus = { id: "33333333-3333-4333-8333-333333333333", name: "Calculus" };
  const items = groups[0].items!.map((lesson, index) => ({ ...lesson, field: index === 0 ? calculus : index === 1 ? algebra : null }));
  render(<TooltipProvider><LessonsList started={false} search="" scope={{ slug: "academy", page: 1 }} initialView="grid" initialStatuses={["purchased", "not_purchased"]} initialGroup="field" groups={[{ ...groups[0], items, fields: [algebra, calculus] }]} now={now} /></TooltipProvider>);
  expect(screen.getAllByRole("heading", { level: 2 }).map(heading => heading.textContent)).toEqual(["Just published", "All lessons", "Algebra", "Calculus", "Unassigned"]);
});

it("switches between grid and list layout locally in My courses", () => {
  open(true);
  expect(screen.getByText("Previously started").getAttribute("data-layout")).toBe("grid");
  fireEvent.click(screen.getByRole("radio", { name: "List view" }));
  expect(screen.getByText("Previously started").getAttribute("data-layout")).toBe("list");
});

it("shows the failed academy alert without claiming zero courses when all academies fail", () => {
  open(true, {}, [{ academy: groups[0].academy, hasMore: false, items: null }]);
  expect(screen.getByText("Could not load Academy.")).toBeTruthy();
  expect(screen.queryByText("No lessons to show")).toBeNull();
});

it("switches between My lessons and Show all in the URL, keeping only the search", () => {
  open(true);
  fireEvent.change(screen.getByRole("searchbox", { name: "Search lessons" }), { target: { value: "alg" } });
  fireEvent.click(screen.getByRole("switch", { name: "Show all" }));
  expect(push).toHaveBeenLastCalledWith("/lessons?q=alg&show=all");
  cleanup();
  open(false);
  expect(screen.getByRole("switch", { name: "Show all" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(screen.getByRole("switch", { name: "Show all" }));
  expect(push).toHaveBeenLastCalledWith("/lessons");
});
