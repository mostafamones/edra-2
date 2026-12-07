// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({ materials: vi.fn() }));
vi.mock("@/modules/content", () => ({ loadStaffStudentLearning: vi.fn(), loadStaffLessonMaterials: api.materials }));
vi.mock("@/modules/attendance", () => ({ loadStudentAttendance: vi.fn() }));
vi.mock("@/modules/assessments", () => ({ loadStudentAssessments: vi.fn() }));
vi.mock("@/components/shared/link", () => ({ default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a> }));
import type { StudentLesson } from "../overview";
import { StudentLessonItem } from "./lesson";

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

function renderLesson(lesson: StudentLesson) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><StudentLessonItem lesson={lesson} academyId="academy" base="/academy" /></QueryClientProvider>);
  return client;
}

it("loads named progress only on expansion, preserves expired completion and reuses the material cache", async () => {
  const itemId = "c25cbb89-7bbf-49dd-af25-70afdc5903ac";
  api.materials.mockResolvedValue([{ id: itemId, title: "Variables", kind: "explanation" }]);
  const client = renderLesson({ id: "lesson", title: "Finished lesson", access: { status: "expired", expiresAt: "2026-10-28T12:00:00Z", grantId: null }, progress: { total: 1, completed: 1, items: [{ itemId, completed: true, watchedSeconds: 90, durationSeconds: 100 }] } } as StudentLesson);
  expect(screen.getByRole("link", { name: "Finished lesson" }).getAttribute("href")).toBe("/academy/content/lesson");
  expect(screen.getByText(/Expired 28 Oct 2026/)).toBeTruthy();
  expect(api.materials).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "View progress: Finished lesson" }));
  await screen.findByText("Variables");
  expect(screen.getByText("Completed")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hide progress: Finished lesson" }));
  fireEvent.click(screen.getByRole("button", { name: "View progress: Finished lesson" }));
  await screen.findByText("Variables");
  expect(api.materials).toHaveBeenCalledTimes(1);
  client.clear();
});

it("shows no progress for a locked lesson", () => {
  renderLesson({ id: "lesson", title: "Later lesson", access: { status: "locked", expiresAt: null, grantId: null }, progress: { total: 2, completed: 0, items: [] } } as StudentLesson);
  expect(screen.getByText("Locked")).toBeTruthy();
  expect(screen.queryByText("0 / 2 completed")).toBeNull();
  expect(screen.queryByRole("button", { name: /progress/ })).toBeNull();
});
