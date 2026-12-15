import type { AcademyAccess, ConnectedAcademy } from "../../api/academies.ts";

/**
 * Home's academy context: one connected academy, or All academies (offered with more than one). Detail
 * routes opened from Home always carry their owning academy, never the All context.
 */
export type HomeSelection = Readonly<{ kind: "academy"; academyId: string }> | Readonly<{ kind: "all" }>;

export const ALL_ACADEMIES: HomeSelection = Object.freeze({ kind: "all" });

export const academySelection = (academyId: string): HomeSelection => ({ kind: "academy", academyId });

export function sameSelection(a: HomeSelection, b: HomeSelection): boolean {
  return a.kind === "all" ? b.kind === "all" : b.kind === "academy" && a.academyId === b.academyId;
}

/** The selector label: the academy's name, or All academies. */
export function selectionLabel(selection: HomeSelection | null, academies: readonly ConnectedAcademy[]): string | null {
  if (!selection) return null;
  if (selection.kind === "all") return "All academies";
  return academies.find((academy) => academy.id === selection.academyId)?.name ?? null;
}

/**
 * The academy whose ID the header shortcut opens: the selected academy, or the first listed one in All
 * academies. Never remembered across openings. Milestone 11 decides which academies actually have an ID
 * (issued code) and may skip to the next one; this only fixes the starting academy.
 */
export function idTarget(selection: HomeSelection | null, academies: readonly ConnectedAcademy[]): string | null {
  if (!selection) return null;
  if (selection.kind === "academy") return academies.some((academy) => academy.id === selection.academyId) ? selection.academyId : null;
  return academies[0]?.id ?? null;
}

/** The other connected academies listed beneath a selected academy. */
export function otherAcademies(selection: HomeSelection | null, academies: readonly ConnectedAcademy[]): readonly ConnectedAcademy[] {
  if (selection?.kind !== "academy") return [];
  return academies.filter((academy) => academy.id !== selection.academyId);
}

/** A short access label for academy rows (All academies, other academies). Active shows nothing. */
export function accessLabel(access: AcademyAccess): string | null {
  switch (access) {
    case "active":
      return null;
    case "not_started":
      return "Registered";
    case "suspended":
      return "Online access suspended";
    case "no_current_year":
      return "No open academic year";
  }
}

/** "Hi, Maya" with a preferred name; "Hi" without one. A name is never invented. */
export function greeting(preferredName: string | null | undefined): string {
  const name = preferredName?.trim();
  return name ? `Hi, ${name}` : "Hi";
}

/** Up to two initials for the avatar, or `null` (the avatar shows the account icon). */
export function initials(preferredName: string | null | undefined): string | null {
  const words = (preferredName ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const letters = words.length === 1 ? [...words[0]!].slice(0, 1) : [[...words[0]!][0]!, [...words[words.length - 1]!][0]!];
  return letters.join("").toLocaleUpperCase();
}

/** "Tuesday, 15 December" in the device locale. */
export function homeDate(now: Date, locale?: string): string {
  return now.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
}
