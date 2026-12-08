import { expect, it } from "vitest";

import { previewParts } from "../../../assignments/components/editor/student-preview";
import { previewQuestions } from "./student-preview";

it("gives the exam preview student-facing content only", () => {
  const { questions } = previewQuestions([
    { title: "A", instructions: "", kind: "question_sheet", questions: [{ prompt: "Q", modelAnswer: "secret", maxScore: "2", choices: [{ label: "x", isCorrect: true }, { label: "y", isCorrect: false }] }] },
    { title: "B", instructions: "", kind: "written_work", questions: [{ prompt: "W", modelAnswer: "model", maxScore: "3", choices: [] }] },
  ]);
  expect(questions.map((question) => question.number)).toEqual([1, 2]);
  const text = JSON.stringify(questions);
  for (const hidden of ["isCorrect", "modelAnswer", "secret", "model", "maxScore"]) expect(text).not.toContain(hidden);
});

it("gives the assignment preview student-facing content only", () => {
  const parts = previewParts([
    { title: "S", instructions: "", kind: "online_questions", maxScore: "", questions: [{ prompt: "Q", maxScore: "1", choices: [{ label: "x", isCorrect: true }, { label: "y", isCorrect: false }] }] },
    { title: "A", instructions: "", kind: "answer_sheet", maxScore: "", questions: [{ prompt: "", maxScore: "1", choices: [{ label: "", isCorrect: true }, { label: "", isCorrect: false }] }] },
    { title: "W", instructions: "", kind: "file_upload", maxScore: "", questions: [{ prompt: "", maxScore: "5", choices: [] }] },
    { title: "L", instructions: "", kind: "legacy", maxScore: "10", questions: [] },
  ]);
  expect(parts.map((part) => part.kind)).toEqual(["online_questions", "answer_sheet", "file_upload"]);
  expect(parts[2].questions).toEqual([]);
  const text = JSON.stringify(parts);
  for (const hidden of ["isCorrect", "maxScore"]) expect(text).not.toContain(hidden);
});
