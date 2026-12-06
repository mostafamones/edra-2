// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { LearningList } from "../access/types";
import { CourseCard } from "./card";

vi.mock("@/components/shared/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a>,
}));

type Unit = LearningList["units"][number];
const now = Date.parse("2026-11-06T10:00:00Z");

function makeUnit(overrides: Partial<Unit> = {}): Unit {
  return {
    id: "unit-1",
    title: "Algebra foundations",
    materialCount: 5,
    publishedAt: "2026-11-03T12:00:00Z",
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

function show(unit: Unit, layout: "grid" | "list" = "grid") {
  render(
    <TooltipProvider>
      <CourseCard unit={unit} slug="math-hub" academyName="Math Hub" now={now} layout={layout} />
    </TooltipProvider>,
  );
}

afterEach(cleanup);

it("shows progress, expiry, material counts and assignments shortcut for an active in-progress course", () => {
  show(makeUnit());
  const link = screen.getByRole("link", { name: "Algebra foundations" });
  expect(link.getAttribute("href")).toBe("/math-hub/units/unit-1");
  expect(screen.getByText("Math Hub")).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "Course completion" }).getAttribute("aria-valuetext")).toBe("2 of 5 completed");
  expect(screen.getByText("40%")).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "Course completion" }).getAttribute("aria-valuetext")).toBe("2 of 5 completed");
  expect(screen.getByText("6d left")).toBeTruthy();
  expect(screen.getByText("2/3")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Assignments for Algebra foundations" }).getAttribute("href")).toBe("/assignments?academy=math-hub&unit=unit-1");
  expect(screen.getByText("Continue")).toBeTruthy();
});

it("marks completed active courses as Completed with a Review step", () => {
  show(makeUnit({
    progress: { completed: 5, total: 5, items: [{ itemId: "v1", completed: true }] },
    contents: [{ kind: "video", total: 5, completed: 5 }],
  }));
  expect(screen.getAllByText("Completed").length).toBeGreaterThanOrEqual(1);
  expect(screen.getByText("100%")).toBeTruthy();
  expect(screen.getByText("Review")).toBeTruthy();
});

it("keeps completion visible when access has expired or passed the clock", () => {
  show(makeUnit({
    access: { status: "active", expiresAt: "2026-11-06T09:00:00Z", grantId: "grant-1" },
  }));
  expect(screen.getByText("Expired")).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "Course completion" }).getAttribute("aria-valuetext")).toBe("2 of 5 completed");
  expect(screen.getByText("Renew")).toBeTruthy();
  expect(screen.queryByRole("link", { name: /Assignments for/ })).toBeNull();
});

it("shows a completed course as completed, not expired, once access lapses", () => {
  show(makeUnit({
    access: { status: "expired", expiresAt: "2026-11-01T09:00:00Z", grantId: "grant-1" },
    progress: { completed: 5, total: 5, items: [{ completed: true }] } as Unit["progress"],
  }));
  expect(screen.queryByText("Expired")).toBeNull();
  expect(screen.getAllByText("Completed").length).toBeGreaterThanOrEqual(1);
});

it("omits progress bars on locked courses and shows total counts", () => {
  show(makeUnit({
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
  show(makeUnit(), "list");
  expect(screen.getByRole("link", { name: "Algebra foundations" })).toBeTruthy();
  expect(screen.getByText("Math Hub")).toBeTruthy();
  expect(screen.getByText("6d left")).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "Course completion" })).toBeTruthy();
  expect(screen.getByText("Continue")).toBeTruthy();
});
