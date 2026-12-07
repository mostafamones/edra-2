// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { EditorDocument } from "../types";
import { assignmentSteps, StudentAssignmentQuestions } from "./questions";

afterEach(cleanup);

const question = (id: string, number: number) => ({ id, number, prompt: "", choices: [] }) as unknown as EditorDocument["parts"][number]["questions"][number];
const doc = {
  recordId: "record", generation: 1, version: 1, answers: {}, leaseUntil: "later", scoringRevision: 1,
  parts: [
    { id: "p1", kind: "online_questions", title: "Basics", instructions: "", questions: [question("a", 1), question("b", 2)] },
    { id: "p2", kind: "file_upload", title: "Written work", instructions: "", questions: [] },
  ],
  files: [],
} as unknown as EditorDocument;

it("gives each question its own step and a Written Work part one step", () => {
  expect(assignmentSteps(doc.parts).map((step) => step.question?.id ?? step.part.id)).toEqual(["a", "b", "p2"]);
});

it("marks answered questions and jumps to the chosen one", () => {
  const onSelect = vi.fn();
  render(<StudentAssignmentQuestions steps={assignmentSteps(doc.parts)} current={0} doc={doc} answers={{ b: "choice" }} conflicts={{}} onSelect={onSelect} />);
  expect(screen.getByText("1 / 2")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Question 2, answered" }));
  fireEvent.click(screen.getByRole("button", { name: "Written work, no files" }));
  expect(onSelect.mock.calls).toEqual([[1], [2]]);
});
