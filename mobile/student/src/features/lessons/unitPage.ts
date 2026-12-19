import type { LessonCounts, LessonRow, LessonScope, UnitNode } from "../../api/studentLessons.ts";
import type { AccountScope } from "../../core/scope.ts";
import { canOpenLesson, lessonStatus, unitProgress, type LessonStatus } from "./library.ts";

/** One visible row of a unit page, flattened from the tree so the page is a single list. */
export type UnitRowItem =
  | Readonly<{
      kind: "section";
      id: string;
      title: string;
      depth: number;
      expanded: boolean;
      /** "2 / 3" (completed of published), or `null` when nothing is published yet. */
      count: string | null;
      /** The full progress wording for screen readers. */
      progressLabel: string;
    }>
  | Readonly<{
      kind: "lesson";
      row: LessonRow;
      depth: number;
      /** The lesson's position among the unit's published lessons ("04"), or `null` for upcoming. */
      number: string | null;
      status: LessonStatus;
      openable: boolean;
    }>;

/** "2 / 3", or `null` without a published lesson. */
export function sectionCount(counts: LessonCounts): string | null {
  return counts.total > 0 ? `${counts.completed} / ${counts.total}` : null;
}

/**
 * The unit's rows in authored tree order, showing a section's children only while it is expanded. Lessons
 * are numbered over the whole unit (collapsed sections included), so a number never changes with expansion;
 * upcoming first publications have no number yet.
 */
export function unitRows(children: readonly UnitNode[], expanded: ReadonlySet<string>, academyName: string, locale?: string, hour12?: boolean): UnitRowItem[] {
  const numbers = lessonNumbers(children);
  const rows: UnitRowItem[] = [];
  const walk = (nodes: readonly UnitNode[], depth: number) => {
    for (const node of nodes) {
      if (node.kind === "section") {
        const open = expanded.has(node.id);
        rows.push({
          kind: "section",
          id: node.id,
          title: node.title,
          depth,
          expanded: open,
          count: sectionCount(node.lessons),
          progressLabel: unitProgress(node.lessons).label,
        });
        if (open) walk(node.children, depth + 1);
      } else {
        const position = numbers.get(node.id);
        rows.push({
          kind: "lesson",
          row: node,
          depth,
          number: position ? String(position).padStart(2, "0") : null,
          status: lessonStatus(node, academyName, locale, hour12),
          openable: canOpenLesson(node),
        });
      }
    }
  };
  walk(children, 0);
  return rows;
}

/** Published lessons' positions (1-based) in tree order. */
export function lessonNumbers(children: readonly UnitNode[]): Map<string, number> {
  const numbers = new Map<string, number>();
  const walk = (nodes: readonly UnitNode[]) => {
    for (const node of nodes) {
      if (node.kind === "section") walk(node.children);
      else if (node.state !== "upcoming") numbers.set(node.id, numbers.size + 1);
    }
  };
  walk(children);
  return numbers;
}

/** The section ids leading to a lesson, outermost first, or `null` when the lesson isn't in the tree. */
export function pathTo(children: readonly UnitNode[], lessonId: string): string[] | null {
  for (const node of children) {
    if (node.kind === "lesson") {
      if (node.id === lessonId) return [];
      continue;
    }
    const inner = pathTo(node.children, lessonId);
    if (inner) return [node.id, ...inner];
  }
  return null;
}

/** The section ids leading to and including a target section, outermost first, or `null` when absent. */
export function pathToSection(children: readonly UnitNode[], sectionId: string): string[] | null {
  for (const node of children) {
    if (node.kind !== "section") continue;
    if (node.id === sectionId) return [node.id];
    const inner = pathToSection(node.children, sectionId);
    if (inner) return [node.id, ...inner];
  }
  return null;
}

/** Every section id in the tree. */
export function sectionIds(children: readonly UnitNode[]): Set<string> {
  const ids = new Set<string>();
  const walk = (nodes: readonly UnitNode[]) => {
    for (const node of nodes) {
      if (node.kind === "section") {
        ids.add(node.id);
        walk(node.children);
      }
    }
  };
  walk(children);
  return ids;
}

export type UnitPlace = Readonly<{ expanded: readonly string[]; offset: number }>;

/**
 * The student's own expansion and scroll position per academy, unit and scope, for one account and one
 * Lessons tab. In memory only: never stored on the device, and empty for any other account.
 */
export class UnitMemory {
  private readonly scope: AccountScope;
  private readonly places = new Map<string, UnitPlace>();

  constructor(scope: AccountScope) {
    this.scope = scope;
  }

  static key(academyId: string, unitId: string, show: LessonScope): string {
    return `${academyId.toLowerCase()}|${unitId.toLowerCase()}|${show}`;
  }

  get(scope: AccountScope, key: string): UnitPlace | null {
    if (scope !== this.scope || !scope.isActive) return null;
    return this.places.get(key) ?? null;
  }

  save(scope: AccountScope, key: string, place: Partial<UnitPlace>): void {
    if (scope !== this.scope || !scope.isActive) {
      this.places.clear();
      return;
    }
    const previous = this.places.get(key) ?? { expanded: [], offset: 0 };
    this.places.set(key, { ...previous, ...place });
  }

  /** Forgets one academy's places (its learning became unavailable or it left). */
  forgetAcademy(academyId: string): void {
    const prefix = `${academyId.toLowerCase()}|`;
    for (const key of [...this.places.keys()]) if (key.startsWith(prefix)) this.places.delete(key);
  }
}
