// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { LearningList, StudentUnitField } from "../access/types";
import { CourseCard } from "./card";

const loadLearningUnit = vi.hoisted(() => vi.fn());
vi.mock("../access/actions", () => ({ loadLearningUnit }));
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "user-1" }, loading: false }) }));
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
    fields: {},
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

function show(unit: Unit, layout: "grid" | "list" = "grid", fields: StudentUnitField[] = []) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider>
        <CourseCard unit={unit} slug="math-hub" academyId="academy-1" academyName="Math Hub" fields={fields} now={now} layout={layout} />
      </TooltipProvider>
    </QueryClientProvider>,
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
  expect(screen.getByText("6d left")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Videos: 3" })).toBeTruthy();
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

it("lists a kind's materials with completion when its count is clicked", async () => {
  loadLearningUnit.mockResolvedValue({ ok: true, value: { userId: "user-1", unit: { items: [
    { id: "v1", kind: "explanation", title: "Intro video", available: true, assessmentKind: null },
    { id: "v3", kind: "explanation", title: "Practice video", available: true, assessmentKind: null },
    { id: "d1", kind: "document", title: "Notes", available: true, assessmentKind: null },
  ], progress: { completed: 1, total: 2, items: [{ itemId: "v1", completed: true }] } } } });
  show(makeUnit());
  const button = screen.getByRole("button", { name: "Videos: 3" });
  fireEvent.pointerDown(button); fireEvent.click(button);
  expect(await screen.findByText("Intro video")).toBeTruthy();
  expect(screen.getByText("Watched")).toBeTruthy();
  expect(screen.getByText("Practice video")).toBeTruthy();
  expect(screen.queryByText("Notes")).toBeNull();
  expect(loadLearningUnit).toHaveBeenCalledWith({ academyId: "academy-1", unitId: "unit-1" });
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

it("names the published type and field values beside the academy", () => {
  const fields = [{ id: "subject", name: "Subject", options: [{ id: "calculus", name: "Calculus" }] }, { id: "term", name: "Term", options: [{ id: "one", name: "Term 1" }] }];
  for (const layout of ["grid", "list"] as const) {
    show(makeUnit({ type: { id: "revision", name: "Revision" }, fields: { subject: "calculus", gone: "x" } }), layout, fields);
    expect(screen.getByText((_, element) => element?.getAttribute("data-slot") === "badge" && element.textContent === "Type: Revision")).toBeTruthy();
    expect(screen.getByTitle("Subject: Calculus").textContent).toBe("Subject: Calculus");
    expect(screen.queryByText(/Term 1/)).toBeNull();
    cleanup();
  }
});
