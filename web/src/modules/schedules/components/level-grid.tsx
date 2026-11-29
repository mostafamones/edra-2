import type { ReactNode } from "react";
import type { LevelSection } from "../derive";

type Props<T> = {
  sections: LevelSection<T>[];
  /** `label` names the audience inside the level: the group, the track, or "Whole level". */
  renderCard: (row: T, label: string, sublabel?: string) => ReactNode;
};

/** A heading per level over a grid of cards: level-wide classes first, then each group's. */
export function LevelGrid<T>({ sections, renderCard }: Props<T>) {
  return (
    <div className="flex flex-col gap-6">
      {sections.map((section) => {
        const count = section.direct.length + section.groups.reduce((total, group) => total + group.rows.length, 0);
        return (
          <section key={section.levelId ?? "unknown"} aria-label={section.name} className="flex flex-col gap-2.5">
            <h2 className="flex items-baseline gap-2 text-sm font-semibold">
              {section.name}
              <span className="text-xs font-normal text-muted-foreground tabular-nums">{count}</span>
            </h2>
            <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {section.direct.map(({ row, track }) => renderCard(row, track ?? "Whole level"))}
              {section.groups.flatMap((group) => group.rows.map((row) => renderCard(row, group.name, group.track)))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
