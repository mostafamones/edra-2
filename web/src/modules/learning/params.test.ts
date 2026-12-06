import { expect, it } from "vitest";
import { fieldsParam, formatFields, unitListParams } from "./params";

const field = "11111111-1111-4111-8111-111111111111", a = "22222222-2222-4222-8222-222222222222", b = "33333333-3333-4333-8333-333333333333";

it("reads unit field filters and grouping from the query, dropping anything malformed", () => {
  expect(fieldsParam(`${field}:${a}.${b}.${a},bad:${a},${b}:nope`)).toEqual({ [field]: [a, b] });
  expect(fieldsParam(undefined)).toEqual({});
  expect(fieldsParam(formatFields({ [field]: [b] }))).toEqual({ [field]: [b] });
  expect(unitListParams({ group: field }).group).toBe(field);
  expect(unitListParams({ group: "title" }).group).toBe("none");
});
