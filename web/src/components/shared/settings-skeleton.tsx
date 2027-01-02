import type { ReactNode } from "react";
import { cn } from "cn";

import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/**
 * Placeholders shaped like the settings compositions (`SettingsGroup`, `SettingsRow`, tables),
 * so a management page holds one skeleton of its own layout until all of its data has answered.
 */
export function SettingsSkeleton({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div role="status" aria-label={label} className={cn("flex flex-col gap-8", className)}>
      <div aria-hidden="true" className="contents">{children}</div>
    </div>
  );
}

/** A `SectionHeader` line: title on the left, an optional action placeholder (full size classes) on the right. */
export function SkeletonHeader({ title = "w-24", action }: { title?: string; action?: string }) {
  return (
    <div className="flex min-h-6 items-center justify-between gap-3 px-2">
      <Skeleton className={cn("h-4", title)} />
      {action && <Skeleton className={cn("shrink-0", action)} />}
    </div>
  );
}

/** A `SettingsGroup`: its header over a border card of rows. */
export function SkeletonGroup({ title, action, children }: { title?: string; action?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <SkeletonHeader title={title} action={action} />
      <div className="divide-y divide-border/60 overflow-hidden rounded-lg border bg-transparent">{children}</div>
    </div>
  );
}

/** A `SettingsRow`: title and optional description on the left, a control of the given size on the right. */
export function SkeletonRow({ title = "w-28", description, control = "h-8 w-20" }: { title?: string; description?: string; control?: string }) {
  return (
    <div className="flex min-h-16 items-center justify-between gap-6 px-6 py-5">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex h-3.5 items-center"><Skeleton className={cn("h-3.5 max-w-full", title)} /></div>
        {description && <div className="flex h-5 items-center"><Skeleton className={cn("h-3.5 max-w-full", description)} /></div>}
      </div>
      <Skeleton className={cn("shrink-0", control)} />
    </div>
  );
}

/** A table with its real headers and placeholder rows; widths are per column. */
export function SkeletonTable({ columns, rows = 6 }: { columns: { label: string; width: string; className?: string }[]; rows?: number }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>{columns.map((column, index) => <TableHead key={index} className={column.className}>{column.label}</TableHead>)}</TableRow>
      </TableHeader>
      <TableBody>
        {Array.from({ length: rows }, (_, row) => (
          <TableRow key={row}>
            {columns.map((column, index) => (
              <TableCell key={index} className={column.className}><Skeleton className={cn("h-4 max-w-full", column.width, column.className?.includes("text-right") && "ml-auto")} /></TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
