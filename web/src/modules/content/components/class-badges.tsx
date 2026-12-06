import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { Classification, UnitField, UnitType } from "../fields";

/** A unit's field and type as badges; an entry missing from its catalog is skipped. With `onField`, a unit without a field offers to add one. */
export function UnitClassBadges({ value, types, fields, onField, className }: {
  value: Classification; types: readonly UnitType[]; fields: readonly UnitField[]; onField?: (fieldId: string) => void; className?: string;
}) {
  const type = value.typeId ? types.find(entry => entry.id === value.typeId) : undefined;
  const field = value.fieldId ? fields.find(entry => entry.id === value.fieldId) : undefined;
  const choices = fields.filter(entry => !entry.retired);
  return <>
    {field && <Badge variant="secondary" dir="auto"><span className="sr-only">Field: </span>{field.name}</Badge>}
    {!value.fieldId && onField && <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="xs" className={cn("h-5 text-muted-foreground/60", className)}><HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />Add field</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 min-w-40 overflow-y-auto">
        {choices.length === 0 ? <DropdownMenuItem disabled>No fields</DropdownMenuItem>
          : choices.map(entry => <DropdownMenuItem key={entry.id} onSelect={() => onField(entry.id)}><span dir="auto" className="truncate">{entry.name}</span></DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>}
    {type && <Badge variant="outline" dir="auto"><span className="sr-only">Type: </span>{type.name}</Badge>}
  </>;
}
