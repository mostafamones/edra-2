import { expect, it } from "vitest";
import { classify, groupByField, matchesFields } from "./fields";

it("matches any filtered field, and everything without a filter", () => {
  expect(matchesFields("calculus", ["algebra", "calculus"])).toBe(true);
  expect(matchesFields("calculus", ["algebra"])).toBe(false);
  expect(matchesFields(undefined, ["algebra"])).toBe(false);
  expect(matchesFields(undefined, [])).toBe(true);
});

it("groups each lesson once in catalog order, keeping order within groups and Unassigned last", () => {
  const lessons = [{ id: 1, f: "b" }, { id: 2 }, { id: 3, f: "a" }, { id: 4, f: "b" }, { id: 5, f: "gone" }];
  const groups = groupByField(lessons, [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }], (lesson: { f?: string }) => lesson.f);
  expect(groups.map(group => [group.label, group.lessons.map(lesson => lesson.id)])).toEqual([["A", [3]], ["B", [1, 4]], ["Unassigned", [2, 5]]]);
});

it("sets or clears the type and the field, dropping empty keys", () => {
  const document = { title: "Lesson", fieldId: "calculus" };
  expect(classify(document, { typeId: "revision" })).toEqual({ title: "Lesson", fieldId: "calculus", typeId: "revision" });
  expect(classify({ ...document, typeId: "revision" }, { typeId: null })).toEqual(document);
  expect(classify(document, { fieldId: "algebra" })).toEqual({ title: "Lesson", fieldId: "algebra" });
  expect(classify(document, { fieldId: null })).toEqual({ title: "Lesson" });
  expect(document).toEqual({ title: "Lesson", fieldId: "calculus" });
});
