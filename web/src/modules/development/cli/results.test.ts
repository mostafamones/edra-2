import { describe, expect, it } from "vitest";

import { assignmentDraftSchema } from "@/modules/assignments/validation";

import { assignmentDraft } from "../../../../scripts/dev-data/scripts/lesson-with-assignment.mjs";
import { replacedParts, statusOf } from "./results";

describe("replacedParts", () => {
  const row = { marks: [{ partId: "a", fromAnswers: true }, { partId: "b", fromAnswers: false }], answers: [{ partId: "c" }] };
  it("names parts whose answers a part mark would replace", () => {
    expect(replacedParts(row, [{ partId: "a" }, { partId: "b" }, { partId: "c" }, { partId: "d" }, { partId: "a" }])).toEqual(["a", "c"]);
    expect(replacedParts(row, [{ partId: "b" }])).toEqual([]);
  });
});

describe("statusOf", () => {
  it("maps results to HTTP statuses", () => {
    expect(statusOf({ ok: true, data: null })).toBe(200);
    expect(statusOf({ ok: false, error: "unauthorized" })).toBe(401);
    expect(statusOf({ ok: false, error: "conflict" })).toBe(409);
    expect(statusOf({ ok: false, error: "apply_required" })).toBe(428);
    expect(statusOf({ ok: false, error: "not_recipient" })).toBe(422);
  });
});

describe("lesson-with-assignment script", () => {
  it("generates prompted file uploads only", () => {
    expect(() => assignmentDraft("preparatory-3", "typed")).toThrow();
    const mode = "upload";
    const draft = assignmentDraftSchema.parse(assignmentDraft("preparatory-3", mode));
    expect(draft.parts[0].responseMode).toBe(mode);
    expect(draft.parts[0].questions.every((question) => question.prompt && !question.choices.length)).toBe(true);
  });

  it("builds a valid assignment draft for each bank course and the foundations fallback", () => {
    for (const level of ["preparatory-3", "secondary-2", "secondary-1"]) {
      const parsed = assignmentDraftSchema.safeParse(assignmentDraft(level));
      expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
      for (const part of parsed.data!.parts) {
        expect(part.questions.length).toBeGreaterThan(0);
        for (const question of part.questions) expect(question.prompt.trim()).not.toBe("");
        if (part.kind === "online_questions") for (const question of part.questions) expect(question.choices.filter((choice) => choice.isCorrect)).toHaveLength(1);
      }
    }
  });
});
