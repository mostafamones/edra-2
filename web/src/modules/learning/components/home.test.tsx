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
vi.mock("@/modules/account", () => ({ useAccountProfile: () => ({ name: "Ana Student" }) }));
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
const trendLabels = () => screen.getAllByText(/· 4 weeks|Mandatory attendance|· avg|^Assessments$|Courses completed|Lessons completed/).filter((node) => node.tagName !== "H2").map((node) => node.textContent);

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
});

it("welcomes the student with quick actions and opens the To do tab", () => {
  nav.search = "academy=room";
  show();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Welcome back, Ana");
  const actions = screen.getByRole("navigation", { name: "Quick actions" });
  expect(within(actions).getByRole("link", { name: "Watch next" }).getAttribute("href")).toContain("lessons/c1");
  expect(within(actions).getByRole("link", { name: "Open calendar" }).getAttribute("href")).toBe("/calendar?academy=room");
  fireEvent.click(within(actions).getByRole("button", { name: "View to do" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByRole("tab", { name: /To do/ }).getAttribute("aria-selected")).toBe("true");
  expect(within(dialog).getByText("Room homework")).toBeTruthy();
  expect(within(dialog).queryByText("Web homework")).toBeNull();
});

it("leaves out Watch next with no course in progress", () => {
  show(data({ courses: [] }));
  expect(screen.queryByRole("link", { name: "Watch next" })).toBeNull();
});

it("opens attendance from the card's View all and names each record's academy", () => {
  show();
  fireEvent.click(within(document.getElementById("student-attendance")!).getByRole("button", { name: "View all" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByRole("tab", { name: /Attendance/ }).getAttribute("aria-selected")).toBe("true");
  expect(within(dialog).getByText("Room Academy")).toBeTruthy();
  fireEvent.mouseDown(within(dialog).getByRole("tab", { name: /Results/ }), { button: 0 });
  expect(within(dialog).getByText("Web Academy")).toBeTruthy();
  // The type is an icon named for screen readers, and the date reads relative to now.
  expect(within(dialog).getByText("Exam").className).toContain("sr-only");
  expect(within(dialog).getByText(/ago$|^in /)).toBeTruthy();
});

it("averages announced assignments and exams together in the Assessments stats card", () => {
  show(data({
    results: [
      { kind: "assignment", id: "a1", title: "HW 1", total: "6", maxScore: "10", feedback: null, publishedAt: "2030-01-01T10:00:00Z", correctedAt: null, academy: room, href: null },
      { kind: "exam", id: "e1", title: "Web exam", total: "10", maxScore: "10", feedback: null, publishedAt: "2030-01-02T10:00:00Z", correctedAt: null, academy: web, href: null },
    ],
  }));
  const card = screen.getByText("Assessments · avg").closest("button") as HTMLElement;
  expect(within(card).getByText("80%")).toBeTruthy();
  expect(within(card).getByText("+40 pts")).toBeTruthy();
  expect(screen.queryByText("Assignments · avg")).toBeNull();
  expect(screen.queryByText("Exams · avg")).toBeNull();
});
