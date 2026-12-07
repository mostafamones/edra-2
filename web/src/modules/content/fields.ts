/** An entry in one of the academy's flat lesson catalogs, sorted by name. Retired entries stay readable where used. */
export type CatalogEntry = { id: string; name: string; retired: boolean };
/** A retired lesson field (such as Algebra): read-only, naming fields in published history and the student list. */
export type LessonField = CatalogEntry;
/** An academy-defined lesson type (such as Revision). A lesson has at most one. */
export type LessonType = CatalogEntry;
/** A lesson's type, as its document stores it. */
export type Classification = { typeId?: string };
/** One change from the lesson menu; null clears the type. */
export type ClassifyChange = { typeId: string | null };

/** Applies one change; an empty value leaves the document without its key, like documents from before types. */
export function classify<T extends Classification>(document: T, change: ClassifyChange): T {
  const next = { ...document };
  if (change.typeId) next.typeId = change.typeId; else delete next.typeId;
  return next;
}

export const UNASSIGNED = "Unassigned";
/** Groups in catalog order with Unassigned last; each lesson once, keeping the incoming order within a group. */
export function groupByField<T>(lessons: readonly T[], fields: readonly { id: string; name: string }[], fieldOf: (lesson: T) => string | undefined) {
  const groups = [...fields.map(field => ({ key: field.id, label: field.name, lessons: [] as T[] })), { key: "unassigned", label: UNASSIGNED, lessons: [] as T[] }];
  for (const lesson of lessons) (groups.find(group => group.key === fieldOf(lesson)) ?? groups[groups.length - 1]).lessons.push(lesson);
  return groups.filter(group => group.lessons.length > 0);
}
