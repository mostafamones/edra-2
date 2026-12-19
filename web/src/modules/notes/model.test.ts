import { describe, expect, it } from "vitest";
import { saveInput, sharedNotes } from "./model";

const id = "a0000000-0000-4000-8000-000000000001";
const academyId = "a0000000-0000-4000-8000-000000000002";
const note = { studentId: id, sessionId: null, student: false, parent: false, body: "Well done", records: [] };
const valid = (fields: object) => saveInput.safeParse({ id, academyId, note: { ...note, ...fields } }).success;

describe("academic note contract", () => {
  it("allows all four audiences for a single student and no sharing for a class", () => {
    for (const student of [true, false]) for (const parent of [true, false]) {
      expect(valid({ student, parent })).toBe(true);
      expect(valid({ student, parent, studentId: null, sessionId: id })).toBe(!student && !parent);
    }
    expect(valid({ studentId: null })).toBe(false);
    expect(valid({ sessionId: id })).toBe(false);
  });

  it("rejects empty text, duplicate links, another student and caller-supplied record data", () => {
    const record = { kind: "exam", id };
    expect(valid({ body: "   " })).toBe(false);
    expect(valid({ records: [record, record] })).toBe(false);
    expect(valid({ records: [{ kind: "student", id }] })).toBe(false);
    expect(valid({ records: [{ ...record, label: "Spoofed" }] })).toBe(false);
    expect(valid({ records: [record, { kind: "content_lesson", id }] })).toBe(true);
  });

  it("strips staff-only data from recipient reads", () => {
    const item = { id, author: "Teacher", created: "2026-12-18T12:00:00Z", body: note.body };
    const record = { kind: "exam", label: "Midterm" };
    expect(sharedNotes.parse([{ ...item, student: true, subject: "Ali", records: [{ ...record, id, destination: id }] }]))
      .toEqual([{ ...item, records: [record] }]);
  });
});
