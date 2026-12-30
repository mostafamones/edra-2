import { memo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { flexRender, type Column, type Row, type Table as TanstackTable } from "@tanstack/react-table";
import { cn } from "cn";

import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { SortDescriptor } from "../../list-params";
import type { StudentRecordRow } from "../../types";
import { COLUMN_LABELS, COLUMN_WIDTHS, isDataColumn, RESIZE_STEP, SELECT_COLUMN } from "../../table/config";
import { clampTrade } from "../../table/layout";
import { HeaderMenu } from "./header-menu";
import { StudentRowMenu, type RowActions } from "./row-menu";

type Props = {
  table: TanstackTable<StudentRecordRow>;
  sorts: SortDescriptor[];
  onSortsChange: (sorts: SortDescriptor[]) => void;
  /** No rows have loaded yet: show placeholder rows. */
  loading: boolean;
  /** Rows are shown while newer results load. */
  fetching: boolean;
  skeletonRows: number;
  /** Rendered instead of the whole table (headers and scroll container included) when a loaded page has no rows. */
  empty: ReactNode;
  isSelected: (id: string) => boolean;
  rowActions: RowActions;
  /** Where a row opens in a new tab. */
  rowHref: (row: StudentRecordRow) => string;
  /** Opens a row in place. */
  onOpen: (row: StudentRecordRow) => void;
};

/**
 * The student table. It always fills its container exactly: selection and actions keep their width and
 * the data columns share the rest in proportion to their TanStack sizes, rendered through a <colgroup>
 * with fixed table layout. Resizing moves the boundary between a column and its right neighbour, so no
 * other column moves. It commits on release; while dragging only the handle and guide move.
 */
export function StudentsDataTable({ empty, ...props }: Props) {
  if (!props.loading && props.table.getRowModel().rows.length === 0) return empty;
  return <PopulatedTable {...props} />;
}

/** Owns the container refs so column resizing reads live geometry on demand without a ResizeObserver. */
function PopulatedTable({ table, sorts, onSortsChange, loading, fetching, skeletonRows, isSelected, rowActions, rowHref, onOpen }: Omit<Props, "empty">) {
  const containerRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const [guideHeight, setGuideHeight] = useState(0);
  const columns = table.getVisibleLeafColumns();
  const rows = table.getRowModel().rows;

  const fixedPx = columns.reduce((sum, column) => sum + (isDataColumn(column.id) ? 0 : column.getSize()), 0);
  const weights = columns.reduce((sum, column) => sum + (isDataColumn(column.id) ? column.getSize() : 0), 0);
  const readScale = () => {
    const available = containerRef.current?.clientWidth ?? 0;
    if (weights <= 0 || available <= 0) return 1;
    return Math.max(0, available - fixedPx) / weights;
  };

  return (
    <div ref={containerRef} className="min-w-0 overflow-hidden">
      <Table
        ref={tableRef}
        aria-busy={loading || fetching || undefined}
        className="w-full table-fixed"
      >
        <colgroup>
          {columns.map((column) => {
            const size = column.getSize();
            const width = !isDataColumn(column.id) || weights <= 0
              ? `${size}px`
              : `calc((100% - ${fixedPx}px) * ${size / weights})`;
            return <col key={column.id} style={{ width }} />;
          })}
        </colgroup>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id} className="hover:[&>td]:bg-transparent">
              {group.headers.map((header, index) => {
                const next = group.headers[index + 1]?.column;
                return (
                <TableHead
                  key={header.id}
                  aria-sort={ariaSort(header.column.id, sorts)}
                  className={cn("relative overflow-visible pl-2", header.column.id === SELECT_COLUMN && "px-0")}
                >
                  <div className={cn("flex min-w-0 items-center", header.column.id === SELECT_COLUMN && "justify-center")}>
                    {isDataColumn(header.column.id) ? (
                      <HeaderMenu
                        columnId={header.column.id}
                        label={COLUMN_LABELS[header.column.id]}
                        sorts={sorts}
                        onSortsChange={onSortsChange}
                        canHide={header.column.getCanHide()}
                        onHide={() => header.column.toggleVisibility(false)}
                        resized={header.column.getSize() !== COLUMN_WIDTHS[header.column.id].size}
                        onResetWidth={() => header.column.resetSize()}
                      />
                    ) : flexRender(header.column.columnDef.header, header.getContext())}
                  </div>
                  {header.column.getCanResize() && next?.getCanResize() && (
                    <ResizeHandle
                      column={header.column}
                      next={next}
                      table={table}
                      readScale={readScale}
                      guideHeight={guideHeight}
                      onResizeStart={() => setGuideHeight(tableRef.current?.offsetHeight ?? 0)}
                    />
                  )}
                </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        {loading ? (
          <TableBody>
            {Array.from({ length: skeletonRows }, (_, index) => (
              <TableRow key={index} className="hover:[&>td]:bg-transparent">
                {columns.map((column) => (
                  <TableCell key={column.id} className={cn("h-12", isDataColumn(column.id) ? "pl-4" : "pl-2", column.id === SELECT_COLUMN && "px-0")}>
                    <Skeleton className={column.id === SELECT_COLUMN ? "mx-auto size-4 rounded-[4px]" : "h-4 w-3/4"} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        ) : (
          <Body
            rows={rows}
            fetching={fetching}
            isSelected={isSelected}
            rowActions={rowActions}
            rowHref={rowHref}
            onOpen={onOpen}
            layoutKey={columns.map((column) => column.id).join(",")}
            columnDefs={table.options.columns}
          />
        )}
      </Table>
    </div>
  );
}

type BodyProps = {
  rows: Row<StudentRecordRow>[];
  fetching: boolean;
  isSelected: (id: string) => boolean;
  rowActions: RowActions;
  rowHref: (row: StudentRecordRow) => string;
  onOpen: (row: StudentRecordRow) => void;
  /** Visible column ids in order; re-renders the body when columns are shown, hidden, or moved. */
  layoutKey: string;
  /** Column definitions; new definitions (for example a changed selection) re-render the body. */
  columnDefs: unknown;
};

/** Rows re-render only for new data or a changed column layout, never while a width is being dragged. */
const Body = memo(function Body({ rows, fetching, isSelected, rowActions, rowHref, onOpen }: BodyProps) {
  /** Opens the row, unless the click belongs to a control, a menu portaled from the row, or a text selection. */
  const openRow = (event: MouseEvent<HTMLTableRowElement>, row: StudentRecordRow) => {
    const target = event.target as Element;
    if (!event.currentTarget.contains(target) || target.closest("a, button, input, [data-row-static]") || window.getSelection()?.toString()) return;
    if (event.ctrlKey || event.metaKey || event.button === 1) window.open(rowHref(row), "_blank", "noopener");
    else onOpen(row);
  };
  return (
    <TableBody className={cn("transition-opacity *:duration-200 *:ease-out *:animate-in *:fade-in *:slide-in-from-bottom-1 *:fill-mode-backwards motion-reduce:*:animate-none", fetching && "opacity-60")}>
      {rows.map((row, index) => (
        <StudentRowMenu key={row.id} row={row.original} actions={rowActions}>
          <TableRow
            data-state={isSelected(row.id) ? "selected" : undefined}
            style={{ animationDelay: `${Math.min(index, 15) * 25}ms` }}
            className="cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            onClick={(event) => openRow(event, row.original)}
            onAuxClick={(event) => { if (event.button === 1) openRow(event, row.original); }}
            onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) onOpen(row.original); }}
          >
            {row.getVisibleCells().map((cell) => (
              <TableCell key={cell.id} data-row-static={isDataColumn(cell.column.id) ? undefined : ""} className={cn("h-12 min-w-0 overflow-hidden", isDataColumn(cell.column.id) ? "pl-4" : "pl-2", cell.column.id === "name" && "text-left", cell.column.id === SELECT_COLUMN && "px-0")}>
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </TableCell>
            ))}
          </TableRow>
        </StudentRowMenu>
      ))}
    </TableBody>
  );
}, (previous, next) =>
  previous.rows === next.rows
  && previous.fetching === next.fetching
  && previous.isSelected === next.isSelected
  && previous.rowActions === next.rowActions
  && previous.rowHref === next.rowHref
  && previous.onOpen === next.onOpen
  && previous.layoutKey === next.layoutKey
  && previous.columnDefs === next.columnDefs);

function ariaSort(columnId: string, sorts: SortDescriptor[]) {
  const sort = sorts.find((item) => item.id === columnId);
  if (!sort) return undefined;
  return sort.desc ? "descending" : "ascending";
}

type HandleProps = {
  column: Column<StudentRecordRow, unknown>;
  /** The column to the right, which gives or takes the width. */
  next: Column<StudentRecordRow, unknown>;
  table: TanstackTable<StudentRecordRow>;
  /** Reads rendered pixels per unit of data column size on demand. */
  readScale: () => number;
  guideHeight: number;
  onResizeStart: () => void;
};

const sized = (column: Column<StudentRecordRow, unknown>) => {
  const size = column.getSize();
  return { size, minSize: column.columnDef.minSize ?? size, maxSize: column.columnDef.maxSize ?? size };
};

/**
 * Drag, double-click, or keyboard handle on a header's right edge. It moves the boundary with the next
 * column, within both columns' limits. During a drag a guide line spans the table where the boundary
 * will land.
 */
function ResizeHandle({ column, next, table, readScale, guideHeight, onResizeStart }: HandleProps) {
  const [drag, setDrag] = useState<{ startX: number; delta: number; scale: number } | null>(null);
  const current = sized(column);
  const neighbour = sized(next);
  const label = isDataColumn(column.id) ? COLUMN_LABELS[column.id] : column.id;
  /** Clamped size change for a boundary move of `pixels`. */
  const trade = (pixels: number, scale: number) => (scale > 0 ? clampTrade(current, neighbour, pixels / scale) : 0);
  const offset = drag ? Math.round(trade(drag.delta, drag.scale) * drag.scale) : 0;

  function commit(delta: number) {
    if (delta === 0) return;
    table.setColumnSizing((sizing) => ({
      ...sizing,
      [column.id]: Math.round(current.size + delta),
      [next.id]: Math.round(neighbour.size - delta),
    }));
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    onResizeStart();
    setDrag({ startX: event.clientX, delta: 0, scale: readScale() });
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (drag) setDrag({ ...drag, delta: event.clientX - drag.startX });
  }

  function onPointerUp() {
    if (!drag) return;
    commit(trade(drag.delta, drag.scale));
    setDrag(null);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const scale = readScale();
    const step = (event.shiftKey ? RESIZE_STEP * 5 : RESIZE_STEP) * scale;
    const keys: Record<string, () => void> = {
      ArrowLeft: () => commit(trade(-step, scale)),
      ArrowRight: () => commit(trade(step, scale)),
      Home: () => commit(trade(-Infinity, scale)),
      End: () => commit(trade(Infinity, scale)),
      Enter: () => column.resetSize(),
    };
    const action = keys[event.key];
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    action();
  }

  const size = Math.round(column.getSize());
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label} column`}
      aria-valuenow={size}
      aria-valuetext={`${size} pixels`}
      title="Drag to resize · double-click to reset"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => { event.stopPropagation(); column.resetSize(); }}
      onKeyDown={onKeyDown}
      className="group/resize absolute top-0 right-0 z-10 flex h-full w-3 cursor-col-resize touch-none justify-center outline-none select-none"
      style={{ transform: `translateX(calc(50% + ${offset}px))` }}
    >
      <div
        aria-hidden="true"
        className={cn(
          "w-px transition-colors group-hover/resize:w-0.5 group-hover/resize:bg-primary/70 group-focus-visible/resize:w-0.5 group-focus-visible/resize:bg-primary",
          drag ? "w-0.5 bg-primary" : "h-1/2 self-center bg-border",
        )}
        style={drag ? { height: guideHeight } : undefined}
      />
    </div>
  );
}
