const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9 };
const STAGES: [RegExp, string][] = [[/^prep(aratory)?$/, "Prep"], [/^sec(ondary)?$/, "Sec"], [/^prim(ary)?$/, "Prim"], [/^(kg|kindergarten)$/, "KG"]];

/**
 * A school level as its short form: "Second Secondary" or "Secondary 2" → "Sec 2", "Third Preparatory" → "Prep 3".
 * Names that are not an ordinal and a known stage (custom or Arabic names) are returned unchanged.
 */
export function shortLevel(name: string): string {
  const words = name.trim().toLowerCase().split(/[\s\-_]+/).filter((w) => w && w !== "grade" && w !== "year");
  if (words.length !== 2) return name;
  const number = (w: string) => ORDINALS[w] ?? (/^\d+(st|nd|rd|th)?$/.test(w) ? parseInt(w, 10) : NaN);
  const stage = (w: string) => STAGES.find(([re]) => re.test(w))?.[1];
  const [a, b] = words;
  const [n, s] = Number.isFinite(number(a)) && stage(b) ? [number(a), stage(b)] : Number.isFinite(number(b)) && stage(a) ? [number(b), stage(a)] : [NaN, undefined];
  if (!s || !(n > 0)) return name;
  return `${s} ${n}`;
}
