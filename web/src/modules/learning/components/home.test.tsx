// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { LearningHomeData } from "../server";

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("@/lib/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  usePathname: () => "/learn",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("@/components/shared/link", () => ({ default: ({ href, children, ...props }: { href: string; children: ReactNode }) => <a href={href} {...props}>{children}</a> }));
vi.mock("@/components/shared/header-actions", () => ({ HeaderActions: ({ children }: { children: ReactNode }) => <header>{children}</header> }));
// The real filter is a Select; buttons keep the test on Home's behaviour.
vi.mock("./academy-filter", () => ({
  AcademyFilter: ({ academies, onChange }: { academies: { slug: string; name: string }[]; onChange: (slug?: string) => void }) => (
    <div>
      <button type="button" onClick={() => onChange(undefined)}>All academies</button>
      {academies.map((academy) => <button key={academy.slug} type="button" onClick={() => onChange(academy.slug)}>{academy.name}</button>)}
    </div>
  ),
}));
vi.mock("@/modules/exams/student/components/status", () => ({ StudentExamStatus: () => <span>Exam status</span> }));

import { LearningHome } from "./home";

const room = { slug: "room", name: "Room Academy" };
const web = { slug: "web", name: "Web Academy" };
const data = (over: Partial<LearningHomeData> = {}): LearningHomeData => ({
  academies: [{ ...room, access: "active", participationType: "in_person" }, { ...web, access: "active", participationType: "online_only" }],
  courses: [
    { id: "c1", title: "Room course", academy: room, completed: 1, total: 4, started: true },
    { id: "c2", title: "Web course", academy: web, completed: 2, total: 2, started: true },
  ],
  due: [
    { id: "a1", title: "Room homework", academy: room, dueAt: null, status: { label: "Not started", tone: "outline" } },
    { id: "a2", title: "Web homework", academy: web, dueAt: null, status: { label: "Not started", tone: "outline" } },
  ],
  awaiting: [],
  upcoming: [],
  failed: [],
  results: [{ kind: "exam", id: "e1", title: "Web exam", total: "9", maxScore: "10", feedback: null, publishedAt: "2030-01-01T10:00:00Z", correctedAt: null, academy: web, href: null }],
  attendance: [{ sessionId: "s1", title: "Class", startedAt: "2030-01-01T10:00:00Z", status: "present", mandatory: true, origin: "expected", academy: room }],
  unread: { results: [], attendance: [] },
  ...over,
} as LearningHomeData);
const show = (value = data()) => render(<TooltipProvider><LearningHome data={value} /></TooltipProvider>);
const trendLabels = () => screen.getAllByText(/· 4 weeks|Mandatory attendance|· avg|^Results$|Courses completed|Lessons completed/).map((node) => node.textContent);

beforeEach(() => {
  nav.search = "";
  nav.replace.mockClear();
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(cleanup);

it("shows four trend cards and attendance across every academy", () => {
  show();
  expect(trendLabels()).toHaveLength(4);
  expect(document.getElementById("student-attendance")).toBeTruthy();
  expect(screen.getByText("Room homework")).toBeTruthy();
  expect(screen.getByText("Web homework")).toBeTruthy();
});

it("narrows to one academy in the browser and keeps the choice in the URL", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Web Academy" }));
  expect(screen.queryByText("Room homework")).toBeNull();
  expect(screen.getByText("Web homework")).toBeTruthy();
  // Online only: three cards and no attendance card.
  expect(trendLabels()).toHaveLength(3);
  expect(document.getElementById("student-attendance")).toBeNull();
  expect(nav.replace).toHaveBeenLastCalledWith("/learn?academy=web", { scroll: false });
  fireEvent.click(screen.getByRole("button", { name: "All academies" }));
  expect(screen.getByText("Room homework")).toBeTruthy();
  expect(nav.replace).toHaveBeenLastCalledWith("/learn", { scroll: false });
});

it("starts from ?academy and drops an unknown one", () => {
  nav.search = "academy=room";
  show();
  expect(screen.queryByText("Web homework")).toBeNull();
  cleanup();
  nav.search = "academy=gone";
  show();
  expect(screen.getByText("Web homework")).toBeTruthy();
  expect(nav.replace).toHaveBeenCalledWith("/learn", { scroll: false });
});

it("opens the records sheet on the matching tab", () => {
  show();
  fireEvent.click(screen.getByText("Attendance · 4 weeks").closest("button")!);
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByRole("tab", { name: /Attendance/ }).getAttribute("aria-selected")).toBe("true");
});

it("shows empty lines when there is nothing to do or continue", () => {
  show(data({ due: [], courses: [], results: [] }));
  expect(screen.getByText("Nothing to do right now")).toBeTruthy();
  expect(screen.getByText("No courses in progress")).toBeTruthy();
  expect(within(screen.getByText("Performance").closest<HTMLElement>("[data-slot=card]")!).getByText("No announced results")).toBeTruthy();
});
