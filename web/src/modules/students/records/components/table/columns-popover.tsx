import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon, DragDropVerticalIcon, Layout3ColumnIcon } from "@hugeicons/core-free-icons";
import {
  closestCenter, DndContext, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { ALWAYS_VISIBLE, COLUMN_LABELS, type DataColumnId } from "../../table/config";
import { moveColumn } from "../../table/preferences";

type Props = {
  order: DataColumnId[];
  visibility: Record<DataColumnId, boolean>;
  onOrderChange: (order: DataColumnId[]) => void;
  onVisibilityChange: (id: DataColumnId, visible: boolean) => void;
  onReset: () => void;
  /** Whether the layout differs from the default, enabling Reset. */
  customized: boolean;
};

/**
 * Show, hide, and reorder data columns. Rows can be dragged by their handle with a mouse, touch, or
 * keyboard (Space to lift, arrows to move), or moved with the arrow buttons.
 */
export function ColumnsPopover({ order, visibility, onOrderChange, onVisibilityChange, onReset, customized }: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const hidden = order.filter((id) => !visibility[id]).length;

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    onOrderChange(arrayMove(order, order.indexOf(active.id as DataColumnId), order.indexOf(over.id as DataColumnId)));
  }

  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="outline" size="icon" aria-label={hidden > 0 ? `Columns, ${hidden} hidden` : "Columns"}><HugeiconsIcon strokeWidth={1.5} icon={Layout3ColumnIcon} /></Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Columns</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-72 gap-0 p-0">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <p className="font-heading text-sm font-semibold">Columns</p>
          <Button variant="ghost" size="sm" className="-mr-2 h-7 text-muted-foreground" disabled={!customized} onClick={onReset}>
            <HugeiconsIcon strokeWidth={1.5} icon={Cancel01Icon} />Reset
          </Button>
        </div>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
          accessibility={{
            screenReaderInstructions: { draggable: "To reorder a column, press Space to lift it, use the arrow keys to move it, and press Space again to drop it." },
            announcements: {
              onDragStart: ({ active }) => `Picked up ${label(active.id)}.`,
              onDragOver: ({ active, over }) => (over ? `${label(active.id)} is now at position ${order.indexOf(over.id as DataColumnId) + 1} of ${order.length}.` : undefined),
              onDragEnd: ({ active, over }) => (over ? `Dropped ${label(active.id)} at position ${order.indexOf(over.id as DataColumnId) + 1}.` : `Dropped ${label(active.id)}.`),
              onDragCancel: ({ active }) => `Moving ${label(active.id)} was cancelled.`,
            },
          }}
        >
          <SortableContext items={order} strategy={verticalListSortingStrategy}>
            <ul className="flex max-h-[60vh] flex-col gap-0.5 overflow-y-auto px-2 pb-2" aria-label="Column order">
              {order.map((id, index) => (
                <ColumnItem
                  key={id}
                  id={id}
                  visible={visibility[id]}
                  first={index === 0}
                  last={index === order.length - 1}
                  onVisibleChange={(visible) => onVisibilityChange(id, visible)}
                  onMove={(direction) => onOrderChange(moveColumn(order, id, direction))}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      </PopoverContent>
    </Popover>
  );
}

const label = (id: string | number) => COLUMN_LABELS[id as DataColumnId] ?? String(id);

type ItemProps = {
  id: DataColumnId;
  visible: boolean;
  first: boolean;
  last: boolean;
  onVisibleChange: (visible: boolean) => void;
  onMove: (direction: -1 | 1) => void;
};

function ColumnItem({ id, visible, first, last, onVisibleChange, onMove }: ItemProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const locked = ALWAYS_VISIBLE.includes(id);
  const checkboxId = `student-column-${id}`;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("group/column flex h-9 items-center gap-1 rounded-md pr-2 pl-1", isDragging ? "relative z-10 bg-muted shadow-sm" : "hover:bg-muted/60 focus-within:bg-muted/60")}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Reorder ${COLUMN_LABELS[id]}`}
        className="flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing"
      >
        <HugeiconsIcon strokeWidth={1.5} icon={DragDropVerticalIcon} className="size-4" />
      </button>
      <label htmlFor={checkboxId} className={cn("min-w-0 flex-1 truncate px-1 text-sm", !visible && "text-muted-foreground")}>
        {COLUMN_LABELS[id]}
      </label>
      {/* The move buttons stay in the tab order and appear on focus, so keyboard users can still reorder without dragging. */}
      <div className="flex opacity-0 transition-opacity group-hover/column:opacity-100 group-focus-within/column:opacity-100">
        <Button variant="ghost" size="icon-xs" disabled={first} onClick={() => onMove(-1)} aria-label={`Move ${COLUMN_LABELS[id]} left`}>
          <HugeiconsIcon strokeWidth={1.5} icon={ArrowUp01Icon} />
        </Button>
        <Button variant="ghost" size="icon-xs" disabled={last} onClick={() => onMove(1)} aria-label={`Move ${COLUMN_LABELS[id]} right`}>
          <HugeiconsIcon strokeWidth={1.5} icon={ArrowDown01Icon} />
        </Button>
      </div>
      <Checkbox id={checkboxId} checked={visible} disabled={locked} onCheckedChange={(checked) => onVisibleChange(checked === true)} className="ml-1" />
    </li>
  );
}
