import type { CurriculumLesson } from "@/modules/content/server";

export type TreeSection = { kind: "section"; id: string; name: string; children: TreeNode[]; lessons: number };
export type TreeNode = TreeSection | { kind: "lesson"; lesson: CurriculumLesson };

/**
 * Nests lessons (already in authored preorder) under their ancestor sections. A section takes the place of its
 * first lesson, which is its authored place among siblings since only branches leading to lessons are returned.
 */
export function buildTree(lessons: readonly CurriculumLesson[]): TreeNode[] {
  const root: TreeNode[] = [];
  const sections = new Map<string, TreeSection>();
  for (const lesson of lessons) {
    let siblings = root;
    for (const { id, name } of lesson.path) {
      let section = sections.get(id);
      if (!section) {
        section = { kind: "section", id, name, children: [], lessons: 0 };
        sections.set(id, section);
        siblings.push(section);
      }
      section.lessons += 1;
      siblings = section.children;
    }
    siblings.push({ kind: "lesson", lesson });
  }
  return root;
}

/** Remembered tree state per list view (scope, Show all and search), so Back restores expansion and position. */
export type TreeMemory = { open: string[]; scrollY: number };
const PREFIX = "edra:lesson-tree:";
export const treeKey = (view: { userId: string; all: boolean; slug?: string; search: string; page?: number }) =>
  PREFIX + JSON.stringify([view.userId, view.all, view.slug ?? "", view.search, view.page ?? 1]);

export function readTreeMemory(key: string): TreeMemory | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? "null");
    return value && Array.isArray(value.open) && typeof value.scrollY === "number" ? { open: value.open.filter((id: unknown) => typeof id === "string"), scrollY: value.scrollY } : null;
  } catch {
    return null;
  }
}

export function writeTreeMemory(key: string, memory: TreeMemory) {
  try {
    sessionStorage.setItem(key, JSON.stringify(memory));
  } catch {
    // Without storage the tree opens at its default path.
  }
}
