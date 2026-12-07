// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PrerequisitePicker } from "./picker";
const lessons = [{ id: "foundation", title: "Fundamentals", assessments: [{ id: "quiz", kind: "exam" as const, title: "Loops quiz" }, { id: "homework", kind: "assignment" as const, title: "Variables homework" }] }, { id: "other", title: "Another lesson", assessments: null }];
afterEach(cleanup);
it("shows only chosen lessons on the page and searches collapsed lessons in the picker", () => {
  const change = vi.fn();
  render(<PrerequisitePicker lessons={lessons} selected={[]} onChange={change} disabled={false} />);
  expect(screen.queryByText("Fundamentals")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add prerequisite" }));
  expect(screen.queryByRole("checkbox", { name: "Loops quiz" })).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Loops" } });
  expect(screen.queryByRole("button", { name: "Another lesson" })).toBeNull();
  expect(screen.queryByRole("checkbox", { name: "Variables homework" })).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Loops quiz" }));
  expect(change).toHaveBeenCalledWith([{ lessonId: "foundation", kind: "access" }, { lessonId: "foundation", kind: "exam", assessmentId: "quiz" }]);
});
it("allows a lesson-only prerequisite even when it has no assessments", () => {
  const change = vi.fn();
  render(<PrerequisitePicker lessons={lessons} selected={[]} onChange={change} disabled={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Add prerequisite" }));
  fireEvent.click(screen.getByRole("button", { name: "Another lesson" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Previously unlocked" }));
  expect(change).toHaveBeenCalledWith([{ lessonId: "other", kind: "access" }]);
});
it("removes a whole prerequisite without displaying the rest of the catalog", () => {
  const change = vi.fn();
  render(<PrerequisitePicker lessons={lessons} selected={[{ lessonId: "foundation", kind: "access" }, { lessonId: "foundation", kind: "exam", assessmentId: "quiz" }]} onChange={change} disabled={false} />);
  expect(screen.queryByText("Another lesson")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Remove Fundamentals" }));
  expect(change).toHaveBeenCalledWith([]);
});
