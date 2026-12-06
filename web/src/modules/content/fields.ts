/** An academy-defined unit field (such as Subject) and its options, sorted by name. Retired entries stay readable where used. */
export type UnitField = { id: string; name: string; retired: boolean; options: { id: string; name: string; retired: boolean }[] };
/** A unit's selections: at most one option per field. */
export type FieldSelections = Record<string, string>;

/** Fields offered for new choices: active fields with at least one active option. */
export const activeFields = (fields: readonly UnitField[]) =>
  fields.filter(field => !field.retired).map(field => ({ ...field, options: field.options.filter(option => !option.retired) })).filter(field => field.options.length > 0);

/** Every selected option in each filtered field: any within a field, all fields together. */
export function matchesFields(selections: FieldSelections | undefined, filters: Readonly<Record<string, readonly string[]>>) {
  return Object.entries(filters).every(([fieldId, options]) => options.length === 0 || options.includes(selections?.[fieldId] ?? ""));
}

export const UNASSIGNED = "Unassigned";
/** Groups in the field's option order with Unassigned last; each unit once, keeping the incoming order within a group. */
export function groupByField<T>(units: readonly T[], field: { options: readonly { id: string; name: string }[] }, selectionsOf: (unit: T) => FieldSelections | undefined, fieldId: string) {
  const groups = [...field.options.map(option => ({ key: option.id, label: option.name, units: [] as T[] })), { key: "unassigned", label: UNASSIGNED, units: [] as T[] }];
  for (const unit of units) {
    const value = selectionsOf(unit)?.[fieldId];
    (groups.find(group => group.key === value) ?? groups[groups.length - 1]).units.push(unit);
  }
  return groups.filter(group => group.units.length > 0);
}
