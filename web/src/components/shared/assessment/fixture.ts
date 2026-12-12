import { z } from "zod";

import { academyInstant } from "@/lib/academy-time";
import { isValidMaxScore } from "@/lib/score";
import { IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_QUESTION_IMAGES } from "./images/tokens";

/**
 * Development assessment fixtures: one versioned JSON file describing a new Assignment or Exam draft as staff
 * author it. Nothing here records work, marks or results, opens an exam window or carries IDs from another
 * environment: unknown keys, including `id`, are rejected rather than ignored, and nothing is truncated or
 * defaulted. Images are embedded once under a name and placed with `{{image:<name>}}` in a prompt or choice.
 *
 * {
 *   "format": "edra.assessment", "version": 1, "type": "assignment" | "exam",
 *   "title": "...", "instructions": "...",
 *   "audience": { "type": "level", "level": "<level id or name>" }
 *             | { "type": "program", "level": "...", "track": "<track name>" }
 *             | { "type": "groups", "groups": ["<group name>"] },        (optional: decide later)
 *   "dueAt": "2026-12-20T18:00" | null,                                   (assignments, academy time)
 *   "timeLimitMinutes": 30 | null,  "solutionNotes": "...",               (exams)
 *   "images": { "<name>": "data:image/png;base64,..." },
 *   "parts": [{ "title": "...", "instructions": "...", "type": "question_sheet" | "answer_sheet" | "written_work",
 *     "questions": [{ "prompt": "...", "marks": 1, "choices": ["...", "..."], "answer": "B", "modelAnswer": "..." }] }]
 * }
 *
 * An assignment Answer Sheet question is `{ "marks", "choices": <count>, "answer" }`; assignment Written Work without
 * responseMode uses numbered scoring slots. Set responseMode to "typed" or "upload" on the part
 * for authored prompts and optional model answers.
 */

export const FIXTURE_FORMAT = "edra.assessment";
export const FIXTURE_VERSION = 1;
export const MAX_FIXTURE_BYTES = 25 * 1024 * 1024;

export type FixtureType = "assignment" | "exam";
export type FixtureLimits = { maxParts: number; maxQuestionsPerPart: number; maxQuestions: number; maxChoices: number; maxPrompt: number; maxChoice: number; maxInstructions: number };
export type FixtureContext = {
  type: FixtureType;
  limits: FixtureLimits;
  levels: { level_id: string }[];
  levelNames: Record<string, string>;
  tracks: { id: string; level_id: string; name: string }[];
  groups: { id: string; name: string }[];
};
export type FixtureIssue = { path: string; message: string };
export type FixtureImage = { name: string; type: string; bytes: Uint8Array };
export type FixtureQuestion = { prompt: string; maxScore: string; choices: { label: string; isCorrect: boolean }[]; modelAnswer: string };
export type FixturePart = { responseMode?: "typed" | "upload"; title: string; instructions: string; kind: "question_sheet" | "answer_sheet" | "written_work"; questions: FixtureQuestion[] };
export type Fixture = {
  type: FixtureType; title: string; instructions: string; solutionNotes: string;
  audience: { audience: "" | "level" | "program" | "groups"; levelId: string; trackId: string; groupIds: string[] };
  due: { date: string; time: string } | null;
  timeLimitMinutes: number | null;
  parts: FixturePart[];
  /** Embedded images by name, each referenced at least once. */
  images: FixtureImage[];
};

const IMAGE_REF = /\{\{image:([^{}]*)\}\}/g;
const IMAGE_NAME = /^[A-Za-z0-9_-]{1,40}$/;
const marks = z.union([z.number(), z.string()]);
const answer = z.union([z.string().regex(/^[A-Ja-j]$/), z.number().int().min(1)]);
const question = z.object({
  prompt: z.string().optional(),
  marks,
  choices: z.union([z.array(z.string()), z.number().int()]).optional(),
  answer: answer.optional(),
  modelAnswer: z.string().optional(),
}).strict();
const part = z.object({
  title: z.string(),
  instructions: z.string().optional(),
  responseMode: z.enum(["typed", "upload"]).optional(),
  type: z.enum(["question_sheet", "answer_sheet", "written_work"]),
  questions: z.array(question),
}).strict();
const audience = z.discriminatedUnion("type", [
  z.object({ type: z.literal("level"), level: z.string() }).strict(),
  z.object({ type: z.literal("program"), level: z.string(), track: z.string() }).strict(),
  z.object({ type: z.literal("groups"), groups: z.array(z.string()).min(1) }).strict(),
]);
const file = z.object({
  format: z.literal(FIXTURE_FORMAT),
  version: z.literal(FIXTURE_VERSION),
  type: z.enum(["assignment", "exam"]),
  title: z.string(),
  instructions: z.string().optional(),
  audience: audience.optional(),
  dueAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullable().optional(),
  timeLimitMinutes: z.number().int().min(1).max(600).nullable().optional(),
  solutionNotes: z.string().optional(),
  images: z.record(z.string(), z.string()).optional(),
  parts: z.array(part).min(1),
}).strict();

const at = (path: readonly PropertyKey[]) => path.reduce<string>((out, key) =>
  typeof key === "number" ? `${out}[${key}]` : out ? `${out}.${String(key)}` : String(key), "") || "file";
const letter = (index: number) => String.fromCharCode(65 + index);

function decodeImage(value: string): { type: string; bytes: Uint8Array } | null {
  const match = /^data:(image\/[a-z+]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return null;
  try {
    return { type: match[1], bytes: Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0)) };
  } catch {
    return null;
  }
}

const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** Validates a fixture file against the selected academy, type and year. Every problem is reported with its location. */
export function parseFixture(text: string, context: FixtureContext): { ok: true; fixture: Fixture } | { ok: false; issues: FixtureIssue[] } {
  if (new TextEncoder().encode(text).length > MAX_FIXTURE_BYTES) {
    return { ok: false, issues: [{ path: "file", message: `The file is larger than ${MAX_FIXTURE_BYTES / 1024 / 1024} MB.` }] };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, issues: [{ path: "file", message: "This is not valid JSON." }] };
  }
  const parsed = file.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map((issue) => ({ path: at(issue.path), message: issue.message })) };
  const data = parsed.data;
  const { limits } = context;
  const issues: FixtureIssue[] = [];
  const issue = (path: string, message: string) => issues.push({ path, message });

  if (data.type !== context.type) issue("type", `This file describes an ${data.type}; open the ${data.type} form to load it.`);
  if (!data.title.trim() || data.title.length > 200) issue("title", "Enter a title of 1 to 200 characters.");
  if ((data.instructions ?? "").length > limits.maxInstructions) issue("instructions", `Use at most ${limits.maxInstructions} characters.`);
  if (context.type === "assignment" && (data.timeLimitMinutes !== undefined || data.solutionNotes !== undefined)) {
    issue(data.timeLimitMinutes !== undefined ? "timeLimitMinutes" : "solutionNotes", "Assignments have no timer or solution notes.");
  }
  if (context.type === "exam" && data.dueAt !== undefined) issue("dueAt", "Exams have no due date; use timeLimitMinutes.");
  let due: Fixture["due"] = null;
  if (data.dueAt) {
    const [date, time] = data.dueAt.split("T");
    if (!academyInstant(date, time)) issue("dueAt", "Enter a real date and time as YYYY-MM-DDTHH:mm.");
    else due = { date, time };
  }

  // Audience references resolve in the selected academy and year only.
  const resolved: Fixture["audience"] = { audience: "", levelId: "", trackId: "", groupIds: [] };
  const target = data.audience;
  if (target && (target.type === "level" || target.type === "program")) {
    const level = context.levels.find((entry) => entry.level_id === target.level || same(context.levelNames[entry.level_id] ?? "", target.level));
    if (!level) issue("audience.level", `No level “${target.level}” in this academy.`);
    else {
      resolved.audience = target.type; resolved.levelId = level.level_id;
      if (target.type === "program") {
        const track = context.tracks.find((entry) => entry.level_id === level.level_id && same(entry.name, target.track));
        if (!track) issue("audience.track", `No track “${target.track}” in this level.`);
        else resolved.trackId = track.id;
      }
    }
  } else if (target?.type === "groups") {
    resolved.audience = "groups";
    target.groups.forEach((name, index) => {
      const matches = context.groups.filter((group) => same(group.name, name));
      if (matches.length !== 1) issue(`audience.groups[${index}]`, matches.length ? `More than one group is named “${name}”.` : `No group “${name}” in this academic year.`);
      else if (!resolved.groupIds.includes(matches[0].id)) resolved.groupIds.push(matches[0].id);
    });
  }

  const images = new Map<string, FixtureImage>();
  for (const [name, value] of Object.entries(data.images ?? {})) {
    const path = `images.${name}`;
    const image = decodeImage(value);
    if (!IMAGE_NAME.test(name)) issue(path, "Name images with letters, digits, - or _ (up to 40).");
    else if (!image) issue(path, "Embed the image as a base64 data URL.");
    else if (!IMAGE_TYPES.includes(image.type)) issue(path, "Use a PNG, JPEG, WebP or GIF image.");
    else if (image.bytes.length > MAX_IMAGE_BYTES) issue(path, "Images can be up to 5 MB.");
    else images.set(name, { name, ...image });
  }
  const used = new Set<string>();
  const refs = (value: string, path: string) => {
    const names = [...value.matchAll(IMAGE_REF)].map((match) => match[1]);
    for (const name of names) {
      if (images.has(name)) used.add(name);
      else issue(path, `Unknown image “${name}”.`);
    }
    return names.length;
  };

  const kinds: Record<FixtureType, readonly string[]> = { assignment: ["question_sheet", "answer_sheet", "written_work"], exam: ["question_sheet", "written_work"] };
  if (data.parts.length > limits.maxParts) issue("parts", `Use at most ${limits.maxParts} parts.`);
  if (data.parts.reduce((sum, entry) => sum + entry.questions.length, 0) > limits.maxQuestions) issue("parts", `Use at most ${limits.maxQuestions} questions in total.`);
  const parts = data.parts.map((entry, p): FixturePart => {
    const base = `parts[${p}]`;
    if (!kinds[context.type].includes(entry.type)) issue(`${base}.type`, `An ${context.type} has no ${entry.type.replace("_", " ")} parts.`);
    if (!entry.title.trim() || entry.title.length > 200) issue(`${base}.title`, "Enter a part title of 1 to 200 characters.");
    if ((entry.instructions ?? "").length > 5000) issue(`${base}.instructions`, "Use at most 5000 characters.");
    if (entry.questions.length > limits.maxQuestionsPerPart) issue(`${base}.questions`, `Use at most ${limits.maxQuestionsPerPart} questions in a part.`);
    if (entry.responseMode && (context.type !== "assignment" || entry.type !== "written_work")) issue(`${base}.responseMode`, "Only assignment essays have a response format.");
    const numbered = context.type === "assignment" && entry.type !== "question_sheet" && !entry.responseMode;
    const questions = entry.questions.map((item, q): FixtureQuestion => {
      const path = `${base}.questions[${q}]`;
      const score = String(item.marks);
      if (!isValidMaxScore(score)) issue(`${path}.marks`, "Enter marks above 0 and up to 1000, with at most two decimals.");
      if (numbered && item.prompt !== undefined) issue(`${path}.prompt`, "Answer Sheet and Written Work slots in an assignment have no question text.");
      if (!numbered && !(item.prompt ?? "").trim()) issue(`${path}.prompt`, "Enter the question text.");
      if ((item.prompt ?? "").length > limits.maxPrompt) issue(`${path}.prompt`, `Use at most ${limits.maxPrompt} characters.`);
      let count = refs(item.prompt ?? "", `${path}.prompt`);
      if (item.modelAnswer !== undefined && (numbered || entry.type !== "written_work")) issue(`${path}.modelAnswer`, "Only authored essays take a model answer.");
      if ((item.modelAnswer ?? "").length > 10000) issue(`${path}.modelAnswer`, "Use at most 10000 characters.");
      let labels: string[] = [];
      if (entry.type === "written_work") {
        if (item.choices !== undefined || item.answer !== undefined) issue(`${path}.choices`, "Written Work questions have no choices.");
      } else if (entry.type === "answer_sheet") {
        if (typeof item.choices !== "number") issue(`${path}.choices`, "Give the number of answer options.");
        else labels = Array.from({ length: item.choices }, () => "");
      } else if (!Array.isArray(item.choices)) issue(`${path}.choices`, "List the choices.");
      else {
        labels = item.choices;
        labels.forEach((label, c) => {
          if (!label.trim()) issue(`${path}.choices[${c}]`, "Fill in every choice.");
          if (label.length > limits.maxChoice) issue(`${path}.choices[${c}]`, `Use at most ${limits.maxChoice} characters.`);
          count += refs(label, `${path}.choices[${c}]`);
        });
      }
      if (entry.type !== "written_work" && (labels.length < 2 || labels.length > limits.maxChoices)) {
        issue(`${path}.choices`, `Use 2 to ${limits.maxChoices} choices.`);
      }
      if (count > MAX_QUESTION_IMAGES) issue(path, `A question can have up to ${MAX_QUESTION_IMAGES} images.`);
      const correct = item.answer === undefined ? -1 : typeof item.answer === "number" ? item.answer - 1 : item.answer.toUpperCase().charCodeAt(0) - 65;
      if (item.answer !== undefined && (correct < 0 || correct >= labels.length)) issue(`${path}.answer`, `Choose an answer between A and ${letter(Math.max(labels.length, 1) - 1)}.`);
      return {
        prompt: item.prompt ?? "", maxScore: score, modelAnswer: item.modelAnswer ?? "",
        choices: labels.map((label, c) => ({ label, isCorrect: c === correct })),
      };
    });
    return { title: entry.title, instructions: entry.instructions ?? "", kind: entry.type, responseMode: entry.responseMode, questions };
  });
  for (const name of images.keys()) if (!used.has(name)) issue(`images.${name}`, "This image is not used by any question.");

  if (issues.length) return { ok: false, issues };
  return {
    ok: true,
    fixture: {
      type: data.type, title: data.title, instructions: data.instructions ?? "", solutionNotes: data.solutionNotes ?? "",
      audience: resolved, due, timeLimitMinutes: data.timeLimitMinutes ?? null, parts, images: [...images.values()],
    },
  };
}

/** Replaces each `{{image:<name>}}` with the stored image's token. */
export const placeImages = (text: string, ids: ReadonlyMap<string, string>) =>
  text.replace(IMAGE_REF, (_, name: string) => `{{image:${ids.get(name)}}}`);
