import { expect, it } from "vitest";
import { groupByField, matchesFields } from "./fields";

it("matches any option within a field and every filtered field", () => {
  const unit = { subject: "calculus", type: "revision" };
  expect(matchesFields(unit, { subject: ["algebra", "calculus"] })).toBe(true);
  expect(matchesFields(unit, { subject: ["calculus"], type: ["lesson"] })).toBe(false);
  expect(matchesFields(undefined, { subject: ["calculus"] })).toBe(false);
  expect(matchesFields(undefined, {})).toBe(true);
});

it("groups each unit once in option order, keeping order within groups and Unassigned last", () => {
  const units = [{ id: 1, f: { s: "b" } }, { id: 2, f: {} }, { id: 3, f: { s: "a" } }, { id: 4, f: { s: "b" } }, { id: 5, f: { s: "gone" } }];
  const groups = groupByField(units, { options: [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }] }, unit => unit.f as Record<string, string>, "s");
  expect(groups.map(group => [group.label, group.units.map(unit => unit.id)])).toEqual([["A", [3]], ["B", [1, 4]], ["Unassigned", [2, 5]]]);
});
