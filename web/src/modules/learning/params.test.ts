import { expect, it } from "vitest";
import { lessonListParams } from "./params";

it("reads the search and Show all, ignoring retired field and grouping values", () => {
  expect(lessonListParams({ q: "  algebra ", show: "all", fields: "x", group: "field" })).toEqual({ search: "algebra", all: true });
  expect(lessonListParams({ show: "yes" })).toEqual({ search: "", all: false });
  expect(lessonListParams({ q: "x".repeat(150) }).search).toHaveLength(100);
});
