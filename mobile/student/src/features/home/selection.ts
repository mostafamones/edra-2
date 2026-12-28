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
 * What the header ID shortcut opens: the selected academy's ID, or (`academyId: null`) the first available ID
 * in All academies. Never remembered across openings. `null` hides the shortcut: no academy in context has a
 * current-year record, so there is no ID to open.
 */
export type IdTarget = Readonly<{ academyId: string | null }>;

export function idTarget(selection: HomeSelection | null, academies: readonly ConnectedAcademy[]): IdTarget | null {
  if (!selection) return null;
  if (selection.kind === "academy") {
    const academy = academies.find((item) => item.id === selection.academyId);
    return academy && academy.access !== "no_current_year" ? { academyId: academy.id } : null;
  }
  return academies.some((academy) => academy.access !== "no_current_year") ? { academyId: null } : null;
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

/** "Hi, Maya" or "Hi, Karim Nabil" using at most the first two name parts; "Hi" without one. */
export function greeting(preferredName: string | null | undefined): string {
  const words = (preferredName ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return words.length ? `Hi, ${words.join(" ")}` : "Hi";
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

export function sameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Milliseconds from `now` until the next local midnight (accounting for DST transitions). */
export function msUntilNextLocalMidnight(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return Math.max(1, next.getTime() - now.getTime());
}

export type LocalDateEnvironment = {
  now: () => Date;
  setTimeout: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout: (id: ReturnType<typeof setTimeout>) => void;
  subscribeForeground: (onForeground: () => void) => () => void;
};

/**
 * Watches the local calendar date, firing `onDateChange` at each local midnight and on foreground
 * transitions when the local day has changed. Returns a cleanup function for timers and listeners.
 */
export function watchLocalDate(
  initialDate: Date,
  onDateChange: (date: Date) => void,
  env: LocalDateEnvironment,
): () => void {
  let current = initialDate;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      env.clearTimeout(timer);
      timer = null;
    }
  };

  const syncAndSchedule = () => {
    if (disposed) return;
    clearTimer();
    const next = env.now();
    if (!sameLocalDay(current, next)) {
      current = next;
      onDateChange(next);
    }
    timer = env.setTimeout(syncAndSchedule, msUntilNextLocalMidnight(next));
  };

  syncAndSchedule();
  const unsubscribe = env.subscribeForeground(syncAndSchedule);

  return () => {
    disposed = true;
    clearTimer();
    unsubscribe();
  };
}
