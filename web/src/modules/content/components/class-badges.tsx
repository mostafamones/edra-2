import { Badge } from "@/components/ui/badge";
import type { Classification, UnitField, UnitType } from "../fields";

/** A unit's type and field values as badges, in catalog order; entries missing from the catalog are skipped. */
export function UnitClassBadges({ value, types, fields }: { value: Classification; types: readonly UnitType[]; fields: readonly UnitField[] }) {
  const type = value.typeId ? types.find(entry => entry.id === value.typeId) : undefined;
  const chosen = fields.flatMap(field => {
    const option = field.options.find(entry => entry.id === value.fields?.[field.id]);
    return option ? [{ field, option }] : [];
  });
  return <>
    {type && <Badge variant="secondary" dir="auto"><span className="sr-only">Type: </span>{type.name}</Badge>}
    {chosen.map(({ field, option }) => (
      <Badge key={field.id} variant="outline" dir="auto" title={`${field.name}: ${option.name}`}><span className="sr-only">{field.name}: </span>{option.name}</Badge>
    ))}
  </>;
}
