import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useUnitFields } from "../field-actions";
import type { FieldSelections } from "../fields";

const NONE = "none";

/**
 * One select per academy unit field, each allowing no option or one. Retired entries appear only while this
 * unit still uses them, so they can be kept or cleared but not newly chosen.
 */
export function UnitFieldSelects({ academyId, value = {}, disabled, onChange }: { academyId: string; value?: FieldSelections; disabled: boolean; onChange: (value: FieldSelections | undefined) => void }) {
  const catalog = useUnitFields(academyId).data ?? [];
  const shown = catalog.flatMap(field => {
    const options = field.options.filter(option => option.id === value[field.id] || (!field.retired && !option.retired));
    return options.length > 0 && (!field.retired || value[field.id]) ? [{ ...field, options }] : [];
  });
  function select(fieldId: string, optionId: string) {
    const next = { ...value };
    if (optionId === NONE) delete next[fieldId]; else next[fieldId] = optionId;
    // No selections leaves the document without the key, like documents from before unit fields.
    onChange(Object.keys(next).length > 0 ? next : undefined);
  }
  return shown.map(field => (
    <Field key={field.id}>
      <FieldLabel htmlFor={`unit-field-${field.id}`}>{field.name}</FieldLabel>
      <Select value={value[field.id] ?? NONE} disabled={disabled} onValueChange={optionId => select(field.id, optionId)}>
        <SelectTrigger id={`unit-field-${field.id}`} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>None</SelectItem>
          {field.options.map(option => <SelectItem key={option.id} value={option.id}>{option.retired || field.retired ? `${option.name} (retired)` : option.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  ));
}
