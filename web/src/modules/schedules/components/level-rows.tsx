import { Fragment, type ReactNode } from "react";
import { IconSchool, IconUsersGroup } from "@/components/shared/icons";

import { TableCell, TableRow } from "@/components/ui/table";
import type { LevelSection } from "../derive";

type Props<T> = {
  sections: LevelSection<T>[];
  columns: number;
  /** `indent` is the first cell's padding class; `track` labels a track-wide row. */
  renderRow: (row: T, indent: string, track?: string) => ReactNode;
};

/** Table body rows: a heading per level, its level-wide rows, then a sub-heading and rows per group. */
export function LevelRows<T>({ sections, columns, renderRow }: Props<T>) {
  return sections.map((section) => (
    <Fragment key={section.levelId ?? "unknown"}>
      <TableRow className="bg-muted/30 hover:bg-muted/30">
        <TableCell colSpan={columns} className="py-1.5">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold">
            <IconSchool className="size-3.5 text-muted-foreground" aria-hidden="true" />{section.name}
          </h3>
        </TableCell>
      </TableRow>
      {section.direct.map(({ row, track }) => renderRow(row, "pl-4", track ?? "Whole level"))}
      {section.groups.map((group) => (
        <Fragment key={group.id}>
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={columns} className="pt-2.5 pb-1 pl-4">
              <h4 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <IconUsersGroup className="size-3.5" aria-hidden="true" />
                <span dir="auto">{group.name}</span>
                {group.track && <span className="font-normal">· {group.track}</span>}
              </h4>
            </TableCell>
          </TableRow>
          {group.rows.map((row) => renderRow(row, "pl-9"))}
        </Fragment>
      ))}
    </Fragment>
  ));
}
