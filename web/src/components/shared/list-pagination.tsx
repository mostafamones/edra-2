import { useId } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, ArrowLeftDoubleIcon, ArrowRight01Icon, ArrowRightDoubleIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

type Props<S extends number> = {
  pageIndex: number;
  pageSize: number;
  total: number;
  onPageChange: (pageIndex: number) => void;
  /** Offered with `onPageSizeChange`; lists with a fixed page size omit both. */
  pageSizes?: readonly S[];
  onPageSizeChange?: (pageSize: S) => void;
  disabled?: boolean;
  /** Names the navigation landmark, such as "Student pages". */
  label: string;
  empty: string;
  className?: string;
};

const number = new Intl.NumberFormat("en");

/** Result range, total, a typed page jump, page navigation and, where offered, rows per page. */
export function ListPagination<S extends number>({ pageIndex, pageSize, total, onPageChange, pageSizes, onPageSizeChange, disabled, label, empty, className }: Props<S>) {
  const sizeId = useId();
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : pageIndex * pageSize + 1;
  const last = Math.min(total, (pageIndex + 1) * pageSize);
  const atStart = pageIndex <= 0;
  const atEnd = pageIndex >= pageCount - 1;

  return (
    <nav aria-label={label} className={cn("flex flex-col-reverse gap-3 text-sm sm:flex-row sm:items-center sm:justify-between", className)}>
      <p className="text-muted-foreground" aria-live="polite">
        {total === 0 ? empty : <>Showing <span className="tabular-nums text-foreground">{number.format(first)}–{number.format(last)}</span> of <span className="tabular-nums text-foreground">{number.format(total)}</span></>}
      </p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {pageSizes && onPageSizeChange && (
          <div className="flex items-center gap-2">
            <label htmlFor={sizeId} className="text-muted-foreground">Rows per page</label>
            <Select value={String(pageSize)} onValueChange={(value) => onPageSizeChange(Number(value) as S)} disabled={disabled}>
              <SelectTrigger id={sizeId} size="sm" className="w-20"><SelectValue /></SelectTrigger>
              <SelectContent>
                {pageSizes.map((size) => <SelectItem key={size} value={String(size)}>{size}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        <span className="flex items-center gap-2 tabular-nums text-muted-foreground">
          Page
          {/* Keyed by page so it resets after any navigation; commits on Enter or blur, and snaps back when the value is invalid. */}
          <Input key={pageIndex} aria-label="Page" inputMode="numeric" defaultValue={pageIndex + 1} disabled={disabled}
            className="h-8 w-14 text-center tabular-nums"
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
            onBlur={(event) => {
              const page = Number(event.currentTarget.value);
              if (Number.isInteger(page) && page >= 1) {
                const next = Math.min(page, pageCount) - 1;
                if (next !== pageIndex) return onPageChange(next);
              }
              event.currentTarget.value = String(pageIndex + 1);
            }} />
          of {number.format(pageCount)}
        </span>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" onClick={() => onPageChange(0)} disabled={disabled || atStart} aria-label="First page"><HugeiconsIcon icon={ArrowLeftDoubleIcon} strokeWidth={1.5} /></Button>
          <Button variant="outline" size="icon-sm" onClick={() => onPageChange(pageIndex - 1)} disabled={disabled || atStart} aria-label="Previous page"><HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} /></Button>
          <Button variant="outline" size="icon-sm" onClick={() => onPageChange(pageIndex + 1)} disabled={disabled || atEnd} aria-label="Next page"><HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} /></Button>
          <Button variant="outline" size="icon-sm" onClick={() => onPageChange(pageCount - 1)} disabled={disabled || atEnd} aria-label="Last page"><HugeiconsIcon icon={ArrowRightDoubleIcon} strokeWidth={1.5} /></Button>
        </div>
      </div>
    </nav>
  );
}
