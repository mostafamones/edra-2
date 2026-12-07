import { HugeiconsIcon } from "@hugeicons/react";
import { Layers01Icon, ShapesIcon } from "@hugeicons/core-free-icons";

import { ContextMenuItem, ContextMenuRadioGroup, ContextMenuRadioItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger } from "@/components/ui/context-menu";
import { DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/components/ui/dropdown-menu";
import { useLessonFields, useLessonTypes } from "../field-actions";
import type { CatalogEntry, Classification, ClassifyChange } from "../fields";

const CONTEXT = { Sub: ContextMenuSub, SubTrigger: ContextMenuSubTrigger, SubContent: ContextMenuSubContent, Item: ContextMenuItem, RadioGroup: ContextMenuRadioGroup, RadioItem: ContextMenuRadioItem, Separator: ContextMenuSeparator };
const DROPDOWN: typeof CONTEXT = { Sub: DropdownMenuSub, SubTrigger: DropdownMenuSubTrigger, SubContent: DropdownMenuSubContent, Item: DropdownMenuItem, RadioGroup: DropdownMenuRadioGroup, RadioItem: DropdownMenuRadioItem, Separator: DropdownMenuSeparator };
const NONE = "none";

/**
 * A lesson's Field and Type submenus, each choosing one entry or None. Retired entries appear only while this lesson
 * still uses them, so they can be kept or cleared but not newly chosen.
 */
export function ClassifySubmenus({ menu, academyId, value, onChange }: {
  menu: "context" | "dropdown"; academyId: string; value: Classification; onChange: (change: ClassifyChange) => void;
}) {
  const types = useLessonTypes(academyId).data ?? [], fields = useLessonFields(academyId).data ?? [];
  return <>
    <Choice menu={menu} label="Field" icon={Layers01Icon} entries={fields} value={value.fieldId} onChange={fieldId => onChange({ fieldId })} />
    <Choice menu={menu} label="Type" icon={ShapesIcon} entries={types} value={value.typeId} onChange={typeId => onChange({ typeId })} />
  </>;
}

function Choice({ menu, label, icon, entries, value, onChange }: {
  menu: "context" | "dropdown"; label: string; icon: typeof ShapesIcon; entries: readonly CatalogEntry[]; value?: string; onChange: (id: string | null) => void;
}) {
  const { Sub, SubTrigger, SubContent, Item, RadioGroup, RadioItem, Separator } = menu === "context" ? CONTEXT : DROPDOWN;
  const shown = entries.filter(entry => !entry.retired || entry.id === value);
  return (
    <Sub>
      <SubTrigger className="gap-2"><HugeiconsIcon icon={icon} strokeWidth={1.5} aria-hidden="true" />{label}</SubTrigger>
      <SubContent className="max-h-80 min-w-40 overflow-y-auto">
        {shown.length === 0 ? <Item disabled>No {label.toLowerCase()}s</Item> : (
          <RadioGroup value={value ?? NONE} onValueChange={id => onChange(id === NONE ? null : id)}>
            <RadioItem value={NONE}>None</RadioItem>
            <Separator />
            {shown.map(entry => <RadioItem key={entry.id} value={entry.id}><span className="truncate">{entry.retired ? `${entry.name} (retired)` : entry.name}</span></RadioItem>)}
          </RadioGroup>
        )}
      </SubContent>
    </Sub>
  );
}
