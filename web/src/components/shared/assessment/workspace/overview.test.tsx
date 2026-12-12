// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { IconAlertTriangle } from "@/components/shared/icons";
import { OverviewContent } from "./overview";

afterEach(cleanup);

const props = {
  parts: [{
    id: "p", position: 1, title: "Loops", detail: "Essay", instructions: "Show your work", Icon: IconAlertTriangle,
    issues: ["Missing marks"], maxScore: "4",
    questions: [{ id: "q", position: 1, number: 7, prompt: "What is recursion?", maxScore: "2", excluded: true }],
  }],
  layout: { identity: "Read carefully", notices: null, showStudents: vi.fn() },
  stats: [{ target: "parts" as const, label: "Total marks", value: "4", sub: "1 part" }, { label: "Students", value: "1", sub: null }],
  ready: true, students: [], maxScore: "4",
};

it("keeps issues visible and discloses question text with original numbering and exclusions", () => {
  render(<OverviewContent {...props}>{null}</OverviewContent>);
  expect(screen.getByText("Missing marks")).toBeTruthy();
  expect(screen.queryByText("Top students")).toBeNull();
  const trigger = screen.getByRole("button", { name: /Loops/ });
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(trigger);
  for (const text of ["Show your work", "Q7", "What is recursion?", "Excluded"]) expect(screen.getByText(text)).toBeTruthy();
  fireEvent.click(trigger);
  expect(screen.queryByText("Q7")).toBeNull();
});

it("retains scores and student navigation during a failed refresh", () => {
  const retry = vi.fn();
  render(<OverviewContent {...props} students={[{ id: "1", name: "Sam", code: null, total: "0", complete: true }]} retry={retry}>Chart</OverviewContent>);
  expect(screen.getByText("Sam")).toBeTruthy();
  fireEvent.click(screen.getByText("Retry"));
  fireEvent.click(screen.getByText("View all"));
  expect(retry).toHaveBeenCalledOnce();
  expect(props.layout.showStudents).toHaveBeenCalledOnce();
});

it("shows an empty draft without results", () => {
  render(<OverviewContent {...props} parts={[]} ready={false}>Chart</OverviewContent>);
  expect(screen.getByText("No parts yet")).toBeTruthy();
  expect(screen.queryByText("Chart")).toBeNull();
});

it("links to parts and reveals longer assessments without hiding setup problems", () => {
  const parts = Array.from({ length: 5 }, (_, i) => ({ ...props.parts[0], id: String(i), title: `Part ${i + 1}`, issues: [] }));
  const { rerender } = render(<OverviewContent {...props} parts={parts}>{null}</OverviewContent>);
  expect(screen.getByRole("link", { name: /Total marks/ }).getAttribute("href")).toBe("#assessment-parts");
  expect(screen.queryByText("Part 5")).toBeNull();
  fireEvent.click(screen.getByText("View all 5"));
  expect(screen.getByText("Part 5")).toBeTruthy();
  fireEvent.click(screen.getByText("Show fewer"));
  rerender(<OverviewContent {...props} parts={[...parts, props.parts[0]]}>{null}</OverviewContent>);
  expect(screen.getByText("Missing marks")).toBeTruthy();
});
