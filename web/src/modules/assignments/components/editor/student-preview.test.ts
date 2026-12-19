import { expect, it } from "vitest";

import { assignmentSteps } from "../../student/components/questions";
import type { FormPart } from "../../validation";
import { previewParts } from "./student-preview";

it("keeps essay prompts in the student flow and excludes model answers, marks and numbered slots", () => {
  const part: FormPart = {
    title: "Lists", instructions: "", kind: "file_upload", maxScore: "",
    questions: ["Explain aliasing", "Explain copying"].map((prompt) => ({
      prompt, choices: [], maxScore: "4", modelAnswer: "Private rubric",
    })),
  };
  const parts = previewParts([{ ...part, responseMode: "typed" }, { ...part, responseMode: "upload" }, part]);
  for (const essay of parts.slice(0, 2)) {
    expect(essay.questions.map((q) => q.prompt)).toEqual(["Explain aliasing", "Explain copying"]);
    for (const question of essay.questions) {
      expect(question).not.toHaveProperty("modelAnswer");
      expect(question).not.toHaveProperty("maxScore");
    }
  }
  expect(parts[2].questions).toEqual([]);
  // Written Work is one page per part: its prompts sit together above the response.
  expect(assignmentSteps(parts).map((step) => [step.part.id, step.question])).toEqual([["part-0", null], ["part-1", null], ["part-2", null]]);
});
