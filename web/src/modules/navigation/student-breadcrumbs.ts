import { studentListPath, STUDENT_GLOBAL_PATHS } from "@/lib/routing";
import { findStudentItem } from "./manifest";

type Academy = { slug: string; name: string };
export type StudentCrumb = { label: string; href?: string };

// An item's list, filtered to its academy so Back-to-list keeps the student's view.
const ITEM_LISTS: Record<string, { section: string; label: string }> = {
  assignments: { section: "assignments", label: "Assignment" },
  exams: { section: "exams", label: "Exam" },
  lessons: { section: "lessons", label: "Lesson" },
};

/** Resolve public student paths and their internal rewrite forms to navigable breadcrumbs. */
export function studentBreadcrumbs(pathname: string, academies: readonly Academy[]): StudentCrumb[] {
  let path = pathname.replace(/\/$/, "") || "/";
  if (path === "/learn") path = "/";
  else if (path.startsWith("/learn/academy/")) path = path.slice("/learn/academy".length);
  else if (path.startsWith("/learn/")) path = path.slice("/learn".length);
  const parts = path.split("/").filter(Boolean);
  const home = { label: "Home", href: "/" };
  if (!parts.length) return [{ label: "Home" }];
  const academy = academies.find((item) => item.slug === parts[0]);
  if (academy) {
    const list = ITEM_LISTS[parts[1]];
    if (!list || parts.length < 3) return [{ label: "Home" }];
    return [home, { label: findStudentItem(`/learn/${list.section}`)?.label ?? list.section, href: studentListPath(list.section, academy.slug) }, { label: list.label }];
  }
  const item = STUDENT_GLOBAL_PATHS.includes(parts[0] as typeof STUDENT_GLOBAL_PATHS[number]) ? findStudentItem(`/learn/${parts[0]}`) : undefined;
  return [home, { label: item?.label ?? "Page" }];
}
