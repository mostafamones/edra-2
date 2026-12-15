import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft01Icon, ArrowRight01Icon, ArrowUp01Icon, Link01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import { useConcernLinks, type ConcernScope } from "../queries";
import { recordKey } from "../records";
import { ConcernFeedback } from "./feedback";
import { ConcernIconButton } from "./icon-button";
import { RecordCard } from "@/components/shared/records/card";

/**
 * The formal concern's records, fixed under the panel header: small links in a horizontal strip that
 * snaps naturally and shows the next card's edge. Collapsing keeps a one-line count. Nothing renders without records.
 */
export function ConcernRecordStrip({ scope, concernId, active }: { scope: ConcernScope; concernId: string; active: boolean }) {
  const links = useConcernLinks(scope, concernId, active);
  const [collapsed, setCollapsed] = useState(false);
  const strip = useRef<HTMLUListElement>(null);
  const [position, setPosition] = useState({ index: 1, start: true, end: true });
  const records = links.data ?? [];
  const paginated = records.length >= 3;
  const measure = useCallback(() => {
    const element = strip.current;
    if (!element) return;
    const max = element.scrollWidth - element.clientWidth;
    const start = Math.abs(element.scrollLeft) < 1;
    const end = Math.abs(element.scrollLeft) >= max - 1;
    const width = (element.firstElementChild as HTMLElement | null)?.offsetWidth ?? element.clientWidth;
    setPosition({ index: end ? records.length : Math.min(records.length, Math.round(Math.abs(element.scrollLeft) / (width + 10)) + 1), start, end });
  }, [records.length]);
  useEffect(() => {
    const element = strip.current;
    if (!element || collapsed || !paginated) return;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure, collapsed, paginated]);
  if (links.isError && !links.data) return <ConcernFeedback retry={() => void links.refetch()}>Could not load linked records</ConcernFeedback>;
  if (!records.length) return null;
  const step = (direction: 1 | -1) => {
    const element = strip.current;
    const width = (element?.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0;
    const rtl = element ? getComputedStyle(element).direction === "rtl" : false;
    element?.scrollBy({ left: direction * (rtl ? -1 : 1) * (width + 10), behavior: "smooth" });
  };
  const count = `${records.length} linked record${records.length === 1 ? "" : "s"}`;
  if (collapsed) return <div className="shrink-0 border-b px-3.5 pb-1">
    <Button type="button" size="xs" variant="ghost" className="text-muted-foreground" aria-expanded={false} onClick={() => setCollapsed(false)}>
      <HugeiconsIcon icon={Link01Icon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />Show {records.length} attachment{records.length === 1 ? "" : "s"}
    </Button>
  </div>;
  return <section aria-label="Linked records" className="shrink-0 border-b pb-1">
    {links.isError && <ConcernFeedback retry={() => void links.refetch()}>Could not refresh linked records</ConcernFeedback>}
    <ul ref={strip} aria-label={count} tabIndex={paginated ? 0 : undefined} onScroll={paginated ? measure : undefined}
      onKeyDown={!paginated ? undefined : (event) => { if (event.key === "ArrowRight" || event.key === "ArrowLeft") { event.preventDefault(); step(event.key === "ArrowRight" ? 1 : -1); } }}
      className="flex snap-x snap-proximity scroll-px-3.5 gap-2.5 overflow-x-auto overscroll-x-contain px-3.5 pt-1 pb-1 outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-scrollbar]:hidden">
      {records.map((record) => <li key={recordKey(record)} className={!paginated ? "h-[3.375rem] min-w-0 flex-1" : "h-[3.375rem] w-[min(17rem,85%)] shrink-0 snap-start last:snap-end"}>
        <RecordCard academyId={scope.academyId} record={record} variant="strip" />
      </li>)}
    </ul>
    <div className="flex items-center justify-between px-3.5">
      <Button type="button" size="xs" variant="ghost" className="text-muted-foreground aria-expanded:bg-transparent aria-expanded:text-muted-foreground hover:text-foreground!" aria-expanded onClick={() => setCollapsed(true)}>
        <HugeiconsIcon icon={ArrowUp01Icon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />Collapse
      </Button>
      {paginated && <div className="flex items-center gap-0.5 text-xs text-muted-foreground">
        <ConcernIconButton label="Previous record" icon={ArrowLeft01Icon} className="size-6 rtl:rotate-180" disabled={position.start} onClick={() => step(-1)} />
        <span className="tabular-nums" aria-live="polite">{`${position.index} / ${records.length}`}</span>
        <ConcernIconButton label="Next record" icon={ArrowRight01Icon} className="size-6 rtl:rotate-180" disabled={position.end} onClick={() => step(1)} />
      </div>}
    </div>
  </section>;
}
