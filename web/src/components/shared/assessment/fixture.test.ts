import { describe, expect, it } from "vitest";

import { parseFixture, placeImages, type FixtureContext } from "./fixture";

const png = "data:image/png;base64,iVBORw0KGgo=";
const context = (type: "assignment" | "exam"): FixtureContext => ({
  type,
  limits: { maxParts: 5, maxQuestionsPerPart: 3, maxQuestions: 6, maxChoices: 4, maxPrompt: 100, maxChoice: 20, maxInstructions: 100 },
  levels: [{ level_id: "secondary-3" }],
  levelNames: { "secondary-3": "Third secondary" },
  tracks: [{ id: "t1", level_id: "secondary-3", name: "Science" }],
  groups: [{ id: "g1", name: "Group A" }, { id: "g2", name: "Twin" }, { id: "g3", name: "twin" }],
});
const base = {
  format: "edra.assessment", version: 1, type: "assignment", title: "Week 3",
  audience: { type: "program", level: "Third secondary", track: "science" }, dueAt: "2026-12-20T18:00",
  images: { graph: png },
  parts: [
    { title: "Sheet", type: "question_sheet", questions: [{ prompt: "Read {{image:graph}}", marks: 2, choices: ["One", "Two"], answer: "B" }] },
    { title: "Bubbles", type: "answer_sheet", questions: [{ marks: 1, choices: 4, answer: 3 }] },
    { title: "Essay", type: "written_work", questions: [{ marks: "5" }] },
  ],
};
const parse = (value: unknown, type: "assignment" | "exam" = "assignment") => parseFixture(JSON.stringify(value), context(type));
const paths = (value: unknown, type: "assignment" | "exam" = "assignment") => {
  const result = parse(value, type);
  return result.ok ? [] : result.issues.map((issue) => issue.path);
};

describe("assessment fixtures", () => {
  it("resolves audience names and keeps every part, mark, key and image placement", () => {
    const result = parse(base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { fixture } = result;
    expect(fixture.audience).toEqual({ audience: "program", levelId: "secondary-3", trackId: "t1", groupIds: [] });
    expect(fixture.due).toEqual({ date: "2026-12-20", time: "18:00" });
    expect(fixture.parts.map((part) => part.kind)).toEqual(["question_sheet", "answer_sheet", "written_work"]);
    expect(fixture.parts[0].questions[0]).toMatchObject({ maxScore: "2", choices: [{ label: "One", isCorrect: false }, { label: "Two", isCorrect: true }] });
    expect(fixture.parts[1].questions[0].choices.map((choice) => choice.isCorrect)).toEqual([false, false, true, false]);
    expect(fixture.parts[2].questions[0]).toMatchObject({ prompt: "", choices: [], maxScore: "5" });
    expect(fixture.images.map((image) => image.name)).toEqual(["graph"]);
    expect(placeImages(fixture.parts[0].questions[0].prompt, new Map([["graph", "id-1"]]))).toBe("Read {{image:id-1}}");
  });

  it("rejects operational IDs, unknown fields and malformed files instead of ignoring them", () => {
    expect(paths({ ...base, id: "x" })).toEqual(["file"]);
    expect(paths({ ...base, parts: [{ ...base.parts[0], questions: [{ id: "x", ...base.parts[0].questions[0] }] }] })).toEqual(["parts[0].questions[0]"]);
    expect(parseFixture("{", context("assignment"))).toEqual({ ok: false, issues: [{ path: "file", message: "This is not valid JSON." }] });
    expect(paths({ ...base, version: 2 })).toEqual(["version"]);
  });

  it("reports each problem at its location without truncating or defaulting content", () => {
    const bad = {
      ...base,
      audience: { type: "groups", groups: ["Group A", "Nope", "Twin"] },
      images: { graph: png, spare: png },
      parts: [
        { title: "Sheet", type: "question_sheet", questions: [
          { prompt: "x".repeat(101), marks: 0, choices: ["A", "B", "C", "D", "E"], answer: "F" },
          { prompt: "Pick {{image:missing}}", marks: 1, choices: ["", "B"] },
        ] },
        { title: "Essay", type: "written_work", questions: [{ prompt: "Not allowed", marks: 1 }] },
      ],
    };
    expect(paths(bad)).toEqual(expect.arrayContaining([
      "audience.groups[1]", "audience.groups[2]", "images.spare",
      "parts[0].questions[0].marks", "parts[0].questions[0].prompt", "parts[0].questions[0].choices", "parts[0].questions[0].answer",
      "parts[0].questions[1].prompt", "parts[0].questions[1].choices[0]", "parts[1].questions[0].prompt",
    ]));
  });

  it("checks type-specific fields", () => {
    expect(paths({ ...base, timeLimitMinutes: 20 })).toContain("timeLimitMinutes");
    const exam = { ...base, type: "exam", dueAt: undefined, timeLimitMinutes: 30, parts: [
      { title: "Essay", type: "written_work", questions: [{ prompt: "Explain {{image:graph}}", marks: 4, modelAnswer: "Because" }] },
    ] };
    const result = parse(exam, "exam");
    expect(result.ok && result.fixture.parts[0].questions[0]).toMatchObject({ modelAnswer: "Because", choices: [] });
    expect(paths({ ...exam, parts: [base.parts[1]] }, "exam")).toContain("parts[0].type");
    expect(paths(base, "exam")).toContain("type");
  });
});

it("requires explicit essay mode for assignment prompts and staff model answers", () => {
  const essay = { type: "written_work", title: "Reasoning", questions: [{ marks: 4, prompt: "Explain.", modelAnswer: "Private" }] };
  const draft = { ...base, images: {}, parts: [essay] };
  expect(parse(draft).ok).toBe(false);
  expect(parse({ ...draft, parts: [{ ...essay, responseMode: "typed" }] }).ok).toBe(false);
  const result = parse({ ...draft, parts: [{ ...essay, responseMode: "upload" }] });
  expect(result.ok && result.fixture.parts[0]).toMatchObject({ responseMode: "upload", questions: [{ modelAnswer: "Private" }] });
});
