// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { EditorDocument, EditorPart } from "../types";
import { StudentAssignmentWrittenWork } from "./written";

vi.mock("@/components/shared/assessment/images/text", () => ({ RichText: ({ value }: { value: string }) => <>{value}</> }));
vi.mock("../actions", () => ({}));
beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const part: EditorPart = {
  id: "p", kind: "file_upload", title: "Essay", instructions: "", responseMode: "upload", mode: "files",
  questions: [{ id: "q", number: 3, prompt: "Explain", choices: [] }],
};
const doc = { recordId: "r", generation: 1, version: 1, answers: {}, leaseUntil: "later", scoringRevision: 1, parts: [part], files: [] } as EditorDocument;
const props = { doc, editor: () => ({ academyId: "a", assignmentId: "b", token: "t" }), conflicts: {}, inOrder: <T,>(run: () => Promise<T>) => run(),
  alive: { current: true }, busy: false, onDocument: vi.fn(), onUploading: vi.fn(), onFailure: vi.fn(), onChoose: vi.fn(), onResolve: vi.fn() };

it.each([[], part.questions.map((question) => ({ ...question, excluded: true }))].map((questions) => ({ questions })))("keeps files available without an answerable question", ({ questions }) => {
  render(<StudentAssignmentWrittenWork {...props} part={{ ...part, questions }} answers={{}} onMode={vi.fn()} />);
  expect(screen.queryByRole("radio", { name: /Text/ })).toBeNull();
  expect(screen.getByRole("button", { name: /Add files/ })).toBeTruthy();
});

it("switches an empty files response to text without asking", async () => {
  const onMode = vi.fn().mockResolvedValue(null);
  render(<StudentAssignmentWrittenWork {...props} part={part} answers={{}} onMode={onMode} />);
  expect(screen.getByRole("button", { name: /Add files/ })).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("radio", { name: /Text/ })));
  expect(onMode).toHaveBeenCalledWith("p", "text", false);
});

it("switches to text without removing accepted files", async () => {
  const onMode = vi.fn().mockResolvedValue(null);
  const withFile = { ...doc, files: [{ id: "f", partId: "p", name: "a.pdf", size: 1, mime: "application/pdf", state: "complete" as const }] };
  render(<StudentAssignmentWrittenWork {...props} doc={withFile} part={part} answers={{}} onMode={onMode} />);
  await act(async () => fireEvent.click(screen.getByRole("radio", { name: /Text/ })));
  expect(screen.queryByRole("button", { name: "Remove files" })).toBeNull();
  expect(onMode).toHaveBeenCalledWith("p", "text", false);
});

it("keeps uploads beside text answers", () => {
  const withFile = { ...doc, files: [{ id: "f", partId: "p", name: "a.pdf", size: 1, mime: "application/pdf", state: "complete" as const }] };
  render(<StudentAssignmentWrittenWork {...props} doc={withFile} part={{ ...part, mode: "text" }} answers={{}} onMode={vi.fn()} />);
  expect(screen.getByRole("textbox", { name: "Answer to question 3" })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Add files/ })).toBeTruthy();
  expect(screen.getByText("a.pdf")).toBeTruthy();
});

it("edits text answers and asks before discarding them for files", async () => {
  const onMode = vi.fn().mockResolvedValue(null);
  const onChoose = vi.fn();
  render(<StudentAssignmentWrittenWork {...props} part={{ ...part, mode: "text" }} answers={{ q: "Draft" }} onChoose={onChoose} onMode={onMode} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Answer to question 3" }), { target: { value: "Edited" } });
  expect(onChoose).toHaveBeenCalledWith("q", "Edited");
  fireEvent.click(screen.getByRole("radio", { name: /Upload files/ }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove text" })));
  expect(onMode).toHaveBeenCalledWith("p", "files", true);
});

it("locks the response while work is saving", () => {
  render(<StudentAssignmentWrittenWork {...props} busy part={part} answers={{}} onMode={vi.fn()} />);
  expect((screen.getByRole("radio", { name: /Text/ }) as HTMLButtonElement).disabled).toBe(true);
});
