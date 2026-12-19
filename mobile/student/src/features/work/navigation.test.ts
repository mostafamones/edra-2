import assert from "node:assert/strict";
import { test } from "node:test";
import type { Editor, Part } from "../../api/work.ts";
import { examDate, partProgress, review, stepAt, steps, tally, workRows } from "./work.ts";

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
function question(number: number, excluded = false) {
  return { id: uuid(), number, prompt: `Prompt ${number}`, points: null, excluded, choices: [] };
}
function part(kind: Part["kind"], questions: Part["questions"], extra: Partial<Part> = {}): Part {
  return { id: uuid(), title: kind, instructions: "", kind, points: null, mode: null, responseMode: null, questions, ...extra };
}
function editor(parts: Part[], extra: Partial<Editor> = {}): Editor {
  return {
    parts,
    answers: {},
    files: [],
    recordId: uuid(),
    generation: 1,
    version: 1,
    leaseUntil: new Date().toISOString(),
    scoringRevision: 1,
    ...extra,
  };
}
const file = (p: Part, state: "pending" | "complete") => ({ id: uuid(), partId: p.id, name: "a.pdf", size: 1, mime: "application/pdf", state });

test("a files-mode written part is one step that counts once, even without questions", () => {
  const online = part("online_questions", [question(1), question(2)]);
  const written = part("file_upload", [question(3), question(4)], { mode: "files" });
  const empty = part("file_upload", [], { mode: "files" });
  const d = editor([online, written, empty]);
  const all = steps(d.parts);
  assert.deepEqual(
    all.map((s) => [s.part.id, s.question?.number]),
    [
      [online.id, 1],
      [online.id, 2],
      [written.id, undefined],
      [empty.id, undefined],
    ],
  );
  assert.deepEqual(tally(d), { done: 0, total: 4 });
  assert.equal(partProgress(d, written), "No files");
  assert.deepEqual(
    review(d).blank.map((s) => s.part.id),
    [online.id, online.id, written.id, empty.id],
  );
  assert.deepEqual(
    review(d).required.map((p) => p.id),
    [written.id, empty.id],
  );

  const pending = { ...d, files: [file(written, "pending")] };
  assert.equal(partProgress(pending, written), "Upload pending");
  assert.ok(review(pending).pending);
  assert.equal(tally(pending).done, 0);

  const attached = { ...d, files: [file(written, "complete"), file(written, "complete"), file(empty, "complete")] };
  assert.equal(partProgress(attached, written), "2 files attached");
  assert.equal(partProgress(attached, empty), "1 file attached");
  assert.deepEqual(tally(attached), { done: 2, total: 4 });
  assert.equal(review(attached).required.length, 0);
  assert.deepEqual(
    review(attached).missing.map((q) => q.number),
    [1, 2],
  );
});

test("text-mode written parts step per answerable question and skip excluded questions first", () => {
  const typed = part("file_upload", [question(5, true), question(6), question(7)], { mode: "text" });
  const sheet = part("answer_sheet", [question(8, true), question(9, true)]);
  const d = editor([typed, sheet], { answers: { [typed.questions[2]!.id]: "Done" } });
  const all = steps(d.parts);
  assert.deepEqual(
    all.map((s) => s.question?.number ?? null),
    [6, 7, null],
  );
  // The first step of a part is its first answerable question, keeping the original number.
  assert.equal(stepAt(all, typed)?.question?.number, 6);
  // A saved position per part is restored; an unknown or excluded one falls back to the first step.
  assert.equal(stepAt(all, typed, typed.questions[2]!.id)?.question?.number, 7);
  assert.equal(stepAt(all, typed, typed.questions[0]!.id)?.question?.number, 6);
  // A part with nothing answerable is one uncounted step.
  assert.equal(stepAt(all, sheet)?.question, undefined);
  assert.deepEqual(tally(d), { done: 1, total: 2 });
  assert.equal(partProgress(d, typed), "1 / 2 answered");
  assert.equal(partProgress(d, sheet), "0 / 0 answered");
  assert.equal(review(d).required.length, 0);
  // Excluded-only text parts are still required because nothing can be typed; files remain possible.
  const blankTyped = part("file_upload", [question(10, true)], { mode: "text" });
  assert.deepEqual(
    review(editor([blankTyped])).required.map((p) => p.id),
    [blankTyped.id],
  );
  assert.equal(tally(editor([blankTyped])).total, 0);
});

test("only exams with a new start window show start dates", () => {
  const at = "2026-12-20T10:00:00.000Z";
  for (const action of ["submitted", "resume", "no_new_starts", "ineligible", "unavailable"] as const) {
    assert.equal(examDate({ action, opensAt: at, closesAt: at }).date, null);
  }
  assert.match(examDate({ action: "start", opensAt: null, closesAt: at }).label, /^Last start /);
  assert.match(examDate({ action: "not_yet_open", opensAt: at, closesAt: at }).label, /^Opens /);
  const [row] = workRows(
    { id: uuid(), name: "Academy" },
    { assignments: [], exams: [{ id: uuid(), title: "Final", opensAt: at, closesAt: at, timeLimitMinutes: 60, action: "submitted" }] },
    Date.now(),
  );
  assert.equal(row?.info, "Submitted");
  assert.equal(row?.date, null);
  assert.ok(row?.submitted);
});
