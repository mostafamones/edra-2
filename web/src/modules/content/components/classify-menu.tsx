import { HugeiconsIcon } from "@hugeicons/react";
import { Layers01Icon, ShapesIcon } from "@hugeicons/core-free-icons";

import { ContextMenuItem, ContextMenuRadioGroup, ContextMenuRadioItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger } from "@/components/ui/context-menu";
import { DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/components/ui/dropdown-menu";
import { useUnitFields, useUnitTypes } from "../field-actions";
import type { Classification, ClassifyChange } from "../fields";

const CONTEXT = { Sub: ContextMenuSub, SubTrigger: ContextMenuSubTrigger, SubContent: ContextMenuSubContent, Item: ContextMenuItem, RadioGroup: ContextMenuRadioGroup, RadioItem: ContextMenuRadioItem, Separator: ContextMenuSeparator };
const DROPDOWN: typeof CONTEXT = { Sub: DropdownMenuSub, SubTrigger: DropdownMenuSubTrigger, SubContent: DropdownMenuSubContent, Item: DropdownMenuItem, RadioGroup: DropdownMenuRadioGroup, RadioItem: DropdownMenuRadioItem, Separator: DropdownMenuSeparator };
const NONE = "none";

/**
 * A unit's Type submenu and one submenu per unit field, each choosing one entry or None. Retired entries appear only
 * while this unit still uses them, so they can be kept or cleared but not newly chosen.
 */
export function ClassifySubmenus({ menu, academyId, value, onChange }: {
  menu: "context" | "dropdown"; academyId: string; value: Classification; onChange: (change: ClassifyChange) => void;
}) {
  const { Sub, SubTrigger, SubContent, Item, RadioGroup, RadioItem, Separator } = menu === "context" ? CONTEXT : DROPDOWN;
  const types = (useUnitTypes(academyId).data ?? []).filter(type => !type.retired || type.id === value.typeId);
  const selections = value.fields ?? {};
  const fields = (useUnitFields(academyId).data ?? []).flatMap(field => {
    const options = field.options.filter(option => option.id === selections[field.id] || (!field.retired && !option.retired));
    return options.length > 0 && (!field.retired || selections[field.id]) ? [{ ...field, options }] : [];
  });
  return (
    <>
      <Sub>
        <SubTrigger className="gap-2"><HugeiconsIcon icon={ShapesIcon} strokeWidth={1.5} aria-hidden="true" />Type</SubTrigger>
        <SubContent className="max-h-80 min-w-40 overflow-y-auto">
          {types.length === 0 ? <Item disabled>No types</Item> : (
            <RadioGroup value={value.typeId ?? NONE} onValueChange={typeId => onChange({ typeId: typeId === NONE ? null : typeId })}>
              <RadioItem value={NONE}>None</RadioItem>
              <Separator />
              {types.map(type => <RadioItem key={type.id} value={type.id}><span className="truncate">{type.retired ? `${type.name} (retired)` : type.name}</span></RadioItem>)}
            </RadioGroup>
          )}
        </SubContent>
      </Sub>
      {fields.map(field => (
        <Sub key={field.id}>
          <SubTrigger className="gap-2"><HugeiconsIcon icon={Layers01Icon} strokeWidth={1.5} aria-hidden="true" /><span className="truncate">{field.name}</span></SubTrigger>
          <SubContent className="max-h-80 min-w-40 overflow-y-auto">
            <RadioGroup value={selections[field.id] ?? NONE} onValueChange={optionId => onChange({ fieldId: field.id, optionId: optionId === NONE ? null : optionId })}>
              <RadioItem value={NONE}>None</RadioItem>
              <Separator />
              {field.options.map(option => <RadioItem key={option.id} value={option.id}><span className="truncate">{option.retired || field.retired ? `${option.name} (retired)` : option.name}</span></RadioItem>)}
            </RadioGroup>
          </SubContent>
        </Sub>
      ))}
    </>
  );
}
