import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A bento (masonry) layout: items keep their natural height and each goes to the currently shorter column, so a card
 * starts right below the one above it instead of on a shared row. Columns follow the container width (at most
 * `maxColumns`, each at least `minColumnWidth`); one column keeps plain document order.
 */
export function Masonry<T>({ items, itemKey, renderItem, minColumnWidth = 360, maxColumns = 2, className, columnClassName }: {
  items: T[]; itemKey: (item: T) => string; renderItem: (item: T) => ReactNode;
  minColumnWidth?: number; maxColumns?: number; className?: string; columnClassName?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(1);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const observer = useRef<ResizeObserver | null>(null);
  const nodes = useRef(new Map<string, HTMLElement>());

  useLayoutEffect(() => {
    const element = container.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const gap = parseFloat(getComputedStyle(element).columnGap) || 0;
      setColumns(Math.max(1, Math.min(maxColumns, Math.floor((element.clientWidth + gap) / (minColumnWidth + gap)))));
    };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(element);
    return () => sizes.disconnect();
  }, [minColumnWidth, maxColumns]);

  useLayoutEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const items = new ResizeObserver((entries) => setHeights((current) => {
      let next = current;
      for (const entry of entries) {
        const key = (entry.target as HTMLElement).dataset.masonryKey;
        const height = Math.round(entry.borderBoxSize?.[0]?.blockSize ?? entry.target.getBoundingClientRect().height);
        if (key && next[key] !== height) next = { ...next, [key]: height };
      }
      return next;
    }));
    observer.current = items;
    nodes.current.forEach((node) => items.observe(node));
    return () => { items.disconnect(); observer.current = null; };
  }, []);

  const track = (key: string) => (node: HTMLElement | null) => {
    const previous = nodes.current.get(key);
    if (previous && previous !== node) observer.current?.unobserve(previous);
    if (node) { nodes.current.set(key, node); observer.current?.observe(node); } else nodes.current.delete(key);
  };

  // Unmeasured items count as equal, which alternates them until their heights are known.
  const lanes: T[][] = Array.from({ length: columns }, () => []);
  const totals = new Array<number>(columns).fill(0);
  for (const item of items) {
    const lane = totals.indexOf(Math.min(...totals));
    lanes[lane].push(item);
    totals[lane] += (heights[itemKey(item)] ?? 1) + 12;
  }

  return (
    <div ref={container} className={cn("flex items-start gap-3", className)}>
      {lanes.map((lane, index) => (
        <div key={index} className={cn("flex min-w-0 flex-1 flex-col gap-3", columnClassName)}>
          {lane.map((item) => {
            const key = itemKey(item);
            return <div key={key} ref={track(key)} data-masonry-key={key} className="min-w-0">{renderItem(item)}</div>;
          })}
        </div>
      ))}
    </div>
  );
}
