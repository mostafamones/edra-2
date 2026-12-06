import { Badge } from "@/components/ui/badge";
import type { Classification, UnitField, UnitType } from "../fields";

/** A unit's type and field as badges; an entry missing from its catalog is skipped. */
export function UnitClassBadges({ value, types, fields }: { value: Classification; types: readonly UnitType[]; fields: readonly UnitField[] }) {
  const type = value.typeId ? types.find(entry => entry.id === value.typeId) : undefined;
  const field = value.fieldId ? fields.find(entry => entry.id === value.fieldId) : undefined;
  return <>
    {type && <Badge variant="secondary" dir="auto"><span className="sr-only">Type: </span>{type.name}</Badge>}
    {field && <Badge variant="outline" dir="auto"><span className="sr-only">Field: </span>{field.name}</Badge>}
  </>;
}
