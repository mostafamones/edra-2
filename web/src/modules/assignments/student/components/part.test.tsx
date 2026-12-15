// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { EditorPart } from "../types";
import { StudentAssignmentPart } from "./part";

vi.mock("@/components/shared/assessment/images/text", () => ({ RichText: ({ value }: { value: string }) => <>{value}</> }));
afterEach(cleanup);

const part = {
  id: "p", kind: "online_questions", title: "Basics", instructions: "",
  questions: [{ id: "q", number: 4, prompt: "Pick one", choices: [{ id: "a", position: 1, label: "Zero" }, { id: "b", position: 2, label: "One" }] }],
} as EditorPart;

it("picks a choice from its letter tile, its card or a typed letter", () => {
  const onChoose = vi.fn();
  render(<StudentAssignmentPart part={part} answers={{ q: "a" }} conflicts={{}} onChoose={onChoose} onResolve={vi.fn()} />);
  expect(screen.queryByText("Basics")).toBeNull();
  expect(screen.getByRole("radio", { name: "A Zero" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(screen.getByRole("radio", { name: "B One" }));
  fireEvent.click(screen.getByText("Zero"));
  fireEvent.keyDown(screen.getByRole("radiogroup"), { key: "b" });
  expect(onChoose.mock.calls).toEqual([["q", "b"], ["q", "a"], ["q", "b"]]);
});

it("edits a recovered essay without rendering answer choices", () => {
  const onChoose = vi.fn();
  render(<StudentAssignmentPart part={{ ...part, kind: "file_upload", responseMode: "typed" }}
    answers={{ q: "Recovered" }} conflicts={{}} onChoose={onChoose} onResolve={vi.fn()} />);
  const field = screen.getByRole("textbox", { name: "Answer to question 4" });
  expect((field as HTMLTextAreaElement).value).toBe("Recovered");
  expect(screen.queryByRole("radio")).toBeNull();
  fireEvent.change(field, { target: { value: "Edited\nanswer" } });
  fireEvent.change(field, { target: { value: "" } });
  expect(onChoose.mock.calls).toEqual([["q", "Edited\nanswer"], ["q", null]]);
});
