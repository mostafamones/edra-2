import { useEffect, useSyncExternalStore } from "react";

import { studentListPath } from "@/lib/routing";

/** Student Exams, Assignments and Lessons lists remember their last query per tab, so detail pages return to the same scope. */

type Section = "exams" | "assignments" | "lessons";
const key = (section: Section, userId?: string) => `edra:student-list:${section}${userId ? ":" + userId : ""}`;

export function rememberStudentList(section: Section, search: string, userId?: string) {
  try {
    sessionStorage.setItem(key(section, userId), new URLSearchParams(search).toString());
  } catch {
    // Without storage, Back opens the list scoped to the item's academy.
  }
}

/** The remembered list when it showed all academies or this one; otherwise the list scoped to this academy. */
export function studentListReturn(section: Section, slug: string, userId?: string): string {
  const fallback = studentListPath(section, slug);
  let stored: string | null = null;
  try {
    stored = sessionStorage.getItem(key(section, userId));
  } catch {
    return fallback;
  }
  if (stored === null) return fallback;
  const query = new URLSearchParams(stored);
  const academy = query.get("academy");
  if (academy !== null && academy !== slug) return fallback;
  const text = query.toString();
  return text ? `/${section}?${text}` : `/${section}`;
}

const subscribe = () => () => {};

export function useStudentListReturn(section: Section, slug: string, userId?: string) {
  return useSyncExternalStore(subscribe, () => studentListReturn(section, slug, userId), () => studentListPath(section, slug));
}

/** Mounted on a list page: records its current query. */
export function useRememberStudentList(section: Section, search: string, userId?: string) {
  useEffect(() => rememberStudentList(section, search, userId), [section, search, userId]);
}
