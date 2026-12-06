import { expect, it } from "vitest";
import { fieldsParam, formatFields, unitListParams } from "./params";

const a = "22222222-2222-4222-8222-222222222222", b = "33333333-3333-4333-8333-333333333333";

it("reads unit field filters and grouping from the query, dropping anything malformed", () => {
  expect(fieldsParam(`${a},${b},${a},bad,${b.toUpperCase()}`)).toEqual([a, b]);
  expect(fieldsParam(undefined)).toEqual([]);
  expect(fieldsParam(formatFields([b]))).toEqual([b]);
  expect(unitListParams({ group: "field" }).group).toBe("field");
  expect(unitListParams({ group: a }).group).toBe("none");
  expect(unitListParams({ group: "title" }).group).toBe("none");
});
