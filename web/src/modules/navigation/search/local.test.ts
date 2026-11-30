import { expect, it } from "vitest";
import { matchStudents, phoneDigits, typedPhone } from "./local";

const row = (id: string, name: string, phone: string, parentPhone = "+201100000000", archived = false) =>
  ({ id, name, phone, parentPhone, levelId: "l", trackId: null, groupId: null, placement: "", archived, version: 1 });
const rows = [row("a", "Nour Ali", "+201012345678"), row("b", "Omar", "+201099999999", "+201012340000"), row("c", "Nour Old", "+201012349999", "+201100000000", true)];

it("normalizes Arabic digits and domestic, +20 and 0020 forms", () => {
  for (const value of ["٠١٠١٢", "0101 2", "+20 1012", "0020-1012", "1012"]) expect(phoneDigits(value)).toBe("201012");
  expect(phoneDigits("Nour")).toBeNull(); expect(phoneDigits("01")).toBeNull();
  expect(typedPhone("٠١٠١٢٣٤٥٦٧٨")).toBe("+201012345678");
});
it("matches phones by prefix, student phones before parent phones and archived last", () => {
  expect(matchStudents(rows, "010123").map(match => [match.row.id, match.via])).toEqual([["a", "phone"], ["c", "phone"], ["b", "parent"]]);
  // No typo tolerance for digits.
  expect(matchStudents(rows, "0101299")).toEqual([]);
});
it("ranks names with the shared search and keeps archived records after active ones", () => {
  expect(matchStudents(rows, "nour").map(match => match.row.id)).toEqual(["a", "c"]);
});
