import { normalizeEgyptianPhone, westernDigits } from "@/lib/phone";
import { searchScore } from "@/lib/search";
import type { StudentIndexRow } from "@/modules/students";

/**
 * Phone-like input as the digits of a stored "+20…" number ("010 1" → "20101"), or null.
 * Digits are matched by prefix only, never with typo tolerance.
 */
export function phoneDigits(query: string) {
  const text = westernDigits(query).trim();
  if (!/^\+?[\d\s().-]+$/.test(text)) return null;
  let digits = text.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = `20${digits.slice(1)}`;
  else if (digits.startsWith("1")) digits = `20${digits}`;
  return digits.length >= 4 ? digits : null;
}

/** A complete valid mobile in canonical form, or null. */
export const typedPhone = (query: string) => normalizeEgyptianPhone(query);

export type StudentMatch = { row: StudentIndexRow; via: "phone" | "parent" | "name" };

/** Local matches from the warm index: phones by prefix (student phone first), names by the shared ranking. */
export function matchStudents(rows: StudentIndexRow[], query: string, limit = 8): StudentMatch[] {
  const digits = phoneDigits(query);
  const rank = (match: StudentMatch) => (match.row.archived ? 1 : 0);
  if (digits) {
    const matches: StudentMatch[] = [];
    for (const row of rows) {
      if (row.phone.slice(1).startsWith(digits)) matches.push({ row, via: "phone" });
      else if (row.parentPhone.slice(1).startsWith(digits)) matches.push({ row, via: "parent" });
    }
    return matches.sort((a, b) => (a.via === b.via ? 0 : a.via === "phone" ? -1 : 1) || rank(a) - rank(b)).slice(0, limit);
  }
  const text = westernDigits(query).trim();
  if (text.length < 2) return [];
  return rows.map(row => ({ row, score: searchScore(row.name, text) })).filter(item => item.score !== null)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || (a.row.archived ? 1 : 0) - (b.row.archived ? 1 : 0))
    .slice(0, limit).map(item => ({ row: item.row, via: "name" as const }));
}
