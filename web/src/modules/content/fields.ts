/** An entry in one of the academy's flat unit catalogs, sorted by name. Retired entries stay readable where used. */
export type CatalogEntry = { id: string; name: string; retired: boolean };
/** An academy-defined unit field (such as Algebra). A unit has at most one. */
export type UnitField = CatalogEntry;
/** An academy-defined unit type (such as Revision). A unit has at most one. */
export type UnitType = CatalogEntry;
/** A unit's type and field, as its document stores them. */
export type Classification = { typeId?: string; fieldId?: string };
/** One change from the unit menu: the type or the field; null clears it. */
export type ClassifyChange = { typeId: string | null } | { fieldId: string | null };

/** Applies one change; an empty value leaves the document without its key, like documents from before types and fields. */
export function classify<T extends Classification>(document: T, change: ClassifyChange): T {
  const next = { ...document };
  const [key, value] = "typeId" in change ? ["typeId", change.typeId] as const : ["fieldId", change.fieldId] as const;
  if (value) next[key] = value; else delete next[key];
  return next;
}

/** Any of the filtered fields; no filter keeps every unit. */
export const matchesFields = (fieldId: string | undefined, filter: readonly string[]) => filter.length === 0 || filter.includes(fieldId ?? "");

export const UNASSIGNED = "Unassigned";
/** Groups in catalog order with Unassigned last; each unit once, keeping the incoming order within a group. */
export function groupByField<T>(units: readonly T[], fields: readonly { id: string; name: string }[], fieldOf: (unit: T) => string | undefined) {
  const groups = [...fields.map(field => ({ key: field.id, label: field.name, units: [] as T[] })), { key: "unassigned", label: UNASSIGNED, units: [] as T[] }];
  for (const unit of units) (groups.find(group => group.key === fieldOf(unit)) ?? groups[groups.length - 1]).units.push(unit);
  return groups.filter(group => group.units.length > 0);
}
