// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { LearningList } from "../access/types";
import { CourseCard } from "./card";

const loadLearningLesson = vi.hoisted(() => vi.fn());
vi.mock("../access/actions", () => ({ loadLearningLesson }));
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "user-1" }, loading: false }) }));
vi.mock("@/components/shared/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a>,
}));

type Lesson = LearningList["lessons"][number];
const now = Date.parse("2026-11-06T10:00:00Z");

function makeLesson(overrides: Partial<Lesson> = {}): Lesson {
  return {
    id: "lesson-1",
    title: "Algebra foundations",
    materialCount: 5,
    publishedAt: "2026-11-03T12:00:00Z",
    field: null,
    type: null,
    access: { status: "active", expiresAt: "2026-11-12T12:00:00Z", grantId: "grant-1" },
    progress: {
      completed: 2,
      total: 5,
      items: [
        { itemId: "v1", completed: true, watchedSeconds: 120 },
        { itemId: "v2", completed: true, watchedSeconds: 120 },
      ],
    },
    contents: [
      { kind: "video", total: 3, completed: 2 },
      { kind: "assignment", total: 1, completed: 0 },
      { kind: "exam", total: 1, completed: 0 },
      { kind: "document", total: 2, completed: 0 },
    ],
    ...overrides,
  };
}

function show(lesson: Lesson, layout: "grid" | "list" = "grid") {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider>
        <CourseCard lesson={lesson} slug="math-hub" academyId="academy-1" academyName="Math Hub" now={now} layout={layout} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

it("shows progress, expiry, material counts and assignments shortcut for an active in-progress course", () => {
  show(makeLesson());
  const link = screen.getByRole("link", { name: "Algebra foundations" });
  expect(link.getAttribute("href")).toBe("/math-hub/lessons/lesson-1");
  expect(screen.getByText("Math Hub")).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "Course completion" }).getAttribute("aria-valuetext")).toBe("2 of 5 completed");
  expect(screen.getByText("40%")).toBeTruthy();
  expect(screen.getByText("6d left")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Videos: 3" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Assignments for Algebra foundations" }).getAttribute("href")).toBe("/assignments?academy=math-hub&lesson=lesson-1");
  expect(screen.getByText("Continue")).toBeTruthy();
});

it("marks completed active courses as Completed with a Review step", () => {
  show(makeLesson({
    progress: { completed: 5, total: 5, items: [{ itemId: "v1", completed: true }] },
    contents: [{ kind: "video", total: 5, completed: 5 }],
  }));
  expect(screen.getAllByText("Completed").length).toBeGreaterThanOrEqual(1);
  expect(screen.getByText("100%")).toBeTruthy();
  expect(screen.getByText("Review")).toBeTruthy();
});

it("keeps completion visible when access has expired or passed the clock", () => {
  show(makeLesson({
    access: { status: "active", expiresAt: "2026-11-06T09:00:00Z", grantId: "grant-1" },
  }));
  expect(screen.getByText("Expired")).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "Course completion" }).getAttribute("aria-valuetext")).toBe("2 of 5 completed");
  expect(screen.getByText("Renew")).toBeTruthy();
  expect(screen.queryByRole("link", { name: /Assignments for/ })).toBeNull();
});

it("shows a completed course as completed, not expired, once access lapses", () => {
  show(makeLesson({
    access: { status: "expired", expiresAt: "2026-11-01T09:00:00Z", grantId: "grant-1" },
    progress: { completed: 5, total: 5, items: [{ completed: true }] } as Lesson["progress"],
  }));
  expect(screen.queryByText("Expired")).toBeNull();
  expect(screen.getAllByText("Completed").length).toBeGreaterThanOrEqual(1);
  expect(screen.getByText("View")).toBeTruthy();
  expect(screen.queryByText("Renew")).toBeNull();
});

it("lists a kind's materials with completion when its count is clicked", async () => {
  loadLearningLesson.mockResolvedValue({ ok: true, value: { userId: "user-1", lesson: { items: [
    { id: "v1", kind: "explanation", title: "Intro video", available: true, assessmentKind: null },
    { id: "v3", kind: "explanation", title: "Practice video", available: true, assessmentKind: null },
    { id: "d1", kind: "document", title: "Notes", available: true, assessmentKind: null },
  ], progress: { completed: 1, total: 2, items: [{ itemId: "v1", completed: true }] } } } });
  show(makeLesson());
  const button = screen.getByRole("button", { name: "Videos: 3" });
  fireEvent.pointerDown(button); fireEvent.click(button);
  expect(await screen.findByText("Intro video")).toBeTruthy();
  expect(screen.getByText("Watched")).toBeTruthy();
  expect(screen.getByText("Practice video")).toBeTruthy();
  expect(screen.queryByText("Notes")).toBeNull();
  expect(loadLearningLesson).toHaveBeenCalledWith({ academyId: "academy-1", lessonId: "lesson-1" });
});

it("omits progress bars on locked courses and shows total counts", () => {
  show(makeLesson({
    access: { status: "locked", expiresAt: null, grantId: null },
    progress: undefined,
    contents: [{ kind: "video", total: 3, completed: 0 }, { kind: "document", total: 2, completed: 0 }],
  }));
  expect(screen.getByText("Locked")).toBeTruthy();
  expect(screen.queryByRole("progressbar", { name: "Course completion" })).toBeNull();
  expect(screen.getByText("3")).toBeTruthy();
  expect(screen.getByText("Unlock")).toBeTruthy();
});

it("renders course details, progress and action cue in list layout", () => {
  show(makeLesson(), "list");
  expect(screen.getByRole("link", { name: "Algebra foundations" })).toBeTruthy();
  expect(screen.getByText("Math Hub")).toBeTruthy();
  expect(screen.getByText("6d left")).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "Course completion" })).toBeTruthy();
  expect(screen.getByText("Continue")).toBeTruthy();
});

it("names the published type and field beside the academy", () => {
  for (const layout of ["grid", "list"] as const) {
    show(makeLesson({ type: { id: "revision", name: "Revision" }, field: { id: "calculus", name: "Calculus" } }), layout);
    const badge = (text: string) => screen.getByText((_, element) => element?.getAttribute("data-slot") === "badge" && element.textContent === text);
    expect(badge("Type: Revision")).toBeTruthy();
    expect(badge("Field: Calculus")).toBeTruthy();
    cleanup();
  }
});
