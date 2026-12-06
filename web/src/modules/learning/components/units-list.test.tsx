// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { unitListParams } from "../params";
import { UnitsList } from "./units-list";

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

vi.mock("@/lib/navigation", () => ({ usePathname: () => "/courses", useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/modules/content/student-cards", () => ({
  COURSE_ROWS: "rows",
  CourseCard: ({ unit, layout }: { unit: { title: string }; layout?: "grid" | "list" }) => (
    <span data-layout={layout}>{unit.title}</span>
  ),
}));

type Groups = React.ComponentProps<typeof UnitsList>["groups"];
const now = Date.parse("2026-11-06T10:00:00Z");
const groups = [{
  academy: { id: "academy", slug: "academy", name: "Academy" } as Groups[number]["academy"],
  hasMore: false,
  items: [
    { id: "expired", title: "Previously started", access: { status: "expired", expiresAt: "2026-11-05T12:00:00Z", grantId: "grant-1" }, progress: { total: 2, completed: 1, items: [{ itemId: "video", completed: true }] } },
    { id: "completed", title: "Completed with access", access: { status: "active", expiresAt: "2026-11-08T12:00:00Z", grantId: "grant-2" }, progress: { total: 1, completed: 1, items: [{ itemId: "video", completed: true }] } },
    { id: "locked", title: "Available to unlock", access: { status: "locked", expiresAt: null, grantId: null } },
  ].map(unit => ({ materialCount: 2, publishedAt: "2026-11-03T12:00:00Z", contents: [], fields: {}, type: null, ...unit })) as NonNullable<Groups[number]["items"]>,
}];

function open(started: boolean, query = {}, customGroups: Groups = groups) {
  const { search, view, statuses, group } = unitListParams(query);
  render(
    <TooltipProvider>
      <UnitsList started={started} search={search} initialView={view} initialStatuses={statuses} initialGroup={group} groups={customGroups} now={now} />
    </TooltipProvider>,
  );
}

afterEach(cleanup);

it("shows expired and completed courses in My courses by default without including units the student hasn't unlocked", () => {
  open(true);
  expect(screen.getByText("Previously started")).toBeTruthy();
  expect(screen.getByText("Completed with access")).toBeTruthy();
  expect(screen.queryByText("Available to unlock")).toBeNull();
});

it("shows all eligible releases in Discover, including units the student already started", () => {
  open(false);
  expect(screen.getByText("Previously started")).toBeTruthy();
  expect(screen.getByText("Completed with access")).toBeTruthy();
  expect(screen.getByText("Available to unlock")).toBeTruthy();
});

it("honors explicit status filters and lets the student recover from an empty filtered result", () => {
  open(true, { status: "active" });
  expect(screen.getByText("No matching courses")).toBeTruthy();
  expect(screen.queryByText("Completed with access")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByText("Previously started")).toBeTruthy();
  expect(screen.getByText("Completed with access")).toBeTruthy();
});

it("groups a selected academy's courses by a unit field in its option order, with Unassigned last", () => {
  const subject = "11111111-1111-4111-8111-111111111111", algebra = "22222222-2222-4222-8222-222222222222", calculus = "33333333-3333-4333-8333-333333333333";
  const items = groups[0].items!.map((unit, index) => ({ ...unit, fields: (index === 0 ? { [subject]: calculus } : index === 1 ? { [subject]: algebra } : {}) as Record<string, string> }));
  const fields = [{ id: subject, name: "Subject", options: [{ id: algebra, name: "Algebra" }, { id: calculus, name: "Calculus" }] }];
  render(<TooltipProvider><UnitsList started={false} search="" scope={{ slug: "academy", page: 1 }} initialView="grid" initialStatuses={["active", "expired", "completed", "locked"] as never} initialGroup={subject} groups={[{ ...groups[0], items, fields }]} now={now} /></TooltipProvider>);
  expect(screen.getAllByRole("heading", { level: 2 }).map(heading => heading.textContent)).toEqual(["Algebra", "Calculus", "Unassigned"]);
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
  expect(screen.queryByText("No courses to show")).toBeNull();
});
