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
  layout: { identity: "Read carefully", notices: null, showStudents: vi.fn(), showQuestions: vi.fn(), showOverview: vi.fn() },
  stats: [{ target: "overview" as const, label: "Average", value: "4", sub: "1 part" }, { label: "Students", value: "1", sub: null }],
  ready: true, loaded: true,
};

it("keeps issues visible and opens the selected part in the sheet", () => {
  render(<OverviewContent {...props}>{null}</OverviewContent>);
  expect(screen.getByText("Missing marks")).toBeTruthy();
  expect(screen.queryByText("Top students")).toBeNull();
  const trigger = screen.getByRole("button", { name: /Loops/ });
  fireEvent.click(trigger);
  expect(props.layout.showQuestions).toHaveBeenCalledWith("p");
  expect(screen.queryByText("What is recursion?")).toBeNull();
});

it("places Parts below Scores", () => {
  render(<OverviewContent {...props}><div>Scores</div></OverviewContent>);
  expect(screen.getByText("Scores").compareDocumentPosition(screen.getByText("Parts"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

it("retains scores and student navigation during a failed refresh", () => {
  const retry = vi.fn();
  render(<OverviewContent {...props} retry={retry}>Chart</OverviewContent>);
  expect(screen.getByText("Chart")).toBeTruthy();
  fireEvent.click(screen.getByText("Retry"));
  fireEvent.click(screen.getByText("Students"));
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
  fireEvent.click(screen.getByText("Average"));
  expect(props.layout.showOverview).toHaveBeenCalledOnce();
  expect(screen.queryByText("Part 5")).toBeNull();
  fireEvent.click(screen.getByText("View all 5"));
  expect(screen.getByText("Part 5")).toBeTruthy();
  fireEvent.click(screen.getByText("Show fewer"));
  rerender(<OverviewContent {...props} parts={[...parts, props.parts[0]]}>{null}</OverviewContent>);
  expect(screen.getByText("Missing marks")).toBeTruthy();
});
