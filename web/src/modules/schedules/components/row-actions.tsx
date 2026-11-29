import { IconArchive, IconDotsVertical, IconEdit } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export type ScheduleActions = { onEdit?: () => void; onArchive?: () => void };

/** The row menu; each action appears only when its handler is set, and the menu only when one does. */
export function RowActions({ title, onEdit, onArchive }: ScheduleActions & { title: string }) {
  if (!onEdit && !onArchive) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Actions for ${title}`}>
          <IconDotsVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onEdit && <DropdownMenuItem onSelect={onEdit}><IconEdit className="size-4" />Edit</DropdownMenuItem>}
        {onArchive && <DropdownMenuItem variant="destructive" onSelect={onArchive}><IconArchive className="size-4" />Archive</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
