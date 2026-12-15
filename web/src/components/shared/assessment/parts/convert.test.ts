import { expect, it } from "vitest";
import { convertQuestion } from "./convert";

const question = { id: "stored", _draftId: "draft", prompt: "Explain arrays", choices: [{ label: "A", isCorrect: true }], maxScore: "4" };
const sibling = { ...question, id: "other", _draftId: "other", prompt: "Explain sets" };
const part = { id: "p", title: "Collections", instructions: "", kind: "online_questions", questions: [question, sibling] };

it("converts a single assignment question to an upload in place", () => {
  const result = convertQuestion([{ ...part, questions: [question] }], 0, 0, "essay", [], 1, 10);
  expect(result?.parts).toEqual([{ ...part, kind: "file_upload", responseMode: "upload", questions: [{ ...question, choices: [] }] }]);
});

it("preserves siblings and marks and detaches moved ids from their former parent", () => {
  const result = convertQuestion([part], 0, 0, "essay", [], 2, 10);
  expect(result?.parts[0].questions).toEqual([sibling]);
  expect(result?.parts[1].questions).toEqual([{ _draftId: "draft", prompt: question.prompt, maxScore: "4", choices: [] }]);
  expect(result?.parts[1].id).toBeUndefined();
  expect(part.questions).toHaveLength(2);
  expect(convertQuestion([part], 0, 0, "essay", [], 1, 10)).toBeNull();
});

it("only reuses upload parts with room and the same instructions", () => {
  const upload = { ...part, id: "upload", kind: "file_upload", responseMode: "upload" as const, questions: [{ ...sibling, choices: [] }] };
  expect(convertQuestion([upload, part], 1, 0, "essay", [], 2, 2)).toMatchObject({ position: 0, selected: 1 });
  expect(convertQuestion([upload, part], 1, 0, "essay", [], 2, 1)).toBeNull();
  expect(convertQuestion([{ ...upload, instructions: "Other" }, part], 1, 0, "essay", [], 2, 2)).toBeNull();
});

it("keeps the existing exam written-work contract", () => {
  const result = convertQuestion([{ ...part, kind: "question_sheet" }], 0, 1, "written_work", [], 2, 10);
  expect(result?.parts[1].kind).toBe("written_work");
  expect(result?.parts[1].responseMode).toBeUndefined();
});
