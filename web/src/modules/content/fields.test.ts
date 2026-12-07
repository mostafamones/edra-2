import { expect, it } from "vitest";
import { classify, groupByField } from "./fields";

it("groups each lesson once in catalog order, keeping order within groups and Unassigned last", () => {
  const lessons = [{ id: 1, f: "b" }, { id: 2 }, { id: 3, f: "a" }, { id: 4, f: "b" }, { id: 5, f: "gone" }];
  const groups = groupByField(lessons, [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }], (lesson: { f?: string }) => lesson.f);
  expect(groups.map(group => [group.label, group.lessons.map(lesson => lesson.id)])).toEqual([["A", [3]], ["B", [1, 4]], ["Unassigned", [2, 5]]]);
});

it("sets or clears the type, dropping an empty key", () => {
  const document: { title: string; typeId?: string } = { title: "Lesson" };
  expect(classify(document, { typeId: "revision" })).toEqual({ title: "Lesson", typeId: "revision" });
  expect(classify({ ...document, typeId: "revision" }, { typeId: null })).toEqual(document);
  expect(document).toEqual({ title: "Lesson" });
});
