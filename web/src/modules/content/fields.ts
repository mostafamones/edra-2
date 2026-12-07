/** An entry in one of the academy's flat lesson catalogs, sorted by name. Retired entries stay readable where used. */
export type CatalogEntry = { id: string; name: string; retired: boolean };
/** An academy-defined lesson field (such as Algebra). A lesson has at most one. */
export type LessonField = CatalogEntry;
/** An academy-defined lesson type (such as Revision). A lesson has at most one. */
export type LessonType = CatalogEntry;
/** A lesson's type and field, as its document stores them. */
export type Classification = { typeId?: string; fieldId?: string };
/** One change from the lesson menu: the type or the field; null clears it. */
export type ClassifyChange = { typeId: string | null } | { fieldId: string | null };

/** Applies one change; an empty value leaves the document without its key, like documents from before types and fields. */
export function classify<T extends Classification>(document: T, change: ClassifyChange): T {
  const next = { ...document };
  const [key, value] = "typeId" in change ? ["typeId", change.typeId] as const : ["fieldId", change.fieldId] as const;
  if (value) next[key] = value; else delete next[key];
  return next;
}

/** Any of the filtered fields; no filter keeps every lesson. */
export const matchesFields = (fieldId: string | undefined, filter: readonly string[]) => filter.length === 0 || filter.includes(fieldId ?? "");

export const UNASSIGNED = "Unassigned";
/** Groups in catalog order with Unassigned last; each lesson once, keeping the incoming order within a group. */
export function groupByField<T>(lessons: readonly T[], fields: readonly { id: string; name: string }[], fieldOf: (lesson: T) => string | undefined) {
  const groups = [...fields.map(field => ({ key: field.id, label: field.name, lessons: [] as T[] })), { key: "unassigned", label: UNASSIGNED, lessons: [] as T[] }];
  for (const lesson of lessons) (groups.find(group => group.key === fieldOf(lesson)) ?? groups[groups.length - 1]).lessons.push(lesson);
  return groups.filter(group => group.lessons.length > 0);
}
