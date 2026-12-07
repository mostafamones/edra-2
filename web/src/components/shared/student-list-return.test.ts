// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";

import { rememberStudentList, studentListReturn } from "./student-list-return";

afterEach(() => sessionStorage.clear());

it("returns a direct link to the list scoped to the item's academy", () => {
  expect(studentListReturn("exams", "science")).toBe("/exams?academy=science");
});

it("restores the remembered list when it covered the item's academy", () => {
  rememberStudentList("assignments", "academy=science&lesson=u1&page=2");
  expect(studentListReturn("assignments", "science")).toBe("/assignments?academy=science&lesson=u1&page=2");
  rememberStudentList("exams", "");
  expect(studentListReturn("exams", "science")).toBe("/exams");
});

it("ignores a list remembered for another academy or section", () => {
  rememberStudentList("assignments", "academy=math&lesson=u1");
  expect(studentListReturn("assignments", "science")).toBe("/assignments?academy=science");
  expect(studentListReturn("exams", "math")).toBe("/exams?academy=math");
});
