import type { MouseEvent, ReactNode } from "react";
import { ArrowRight01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { cardVariant } from "@/components/shared/card-variant";
import Link from "@/components/shared/link";
import { useOpenSheet } from "@/components/shared/sheet-stack";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { staffAcademyHref } from "@/lib/routing";
import { cn } from "@/lib/utils";
import { useAuth } from "@/modules/auth";
import { LessonReferenceCard } from "@/modules/content";
import { StudentReferenceCard } from "@/modules/students";
import { RECORD_KIND_ICONS, RECORD_KIND_LABELS, UNAVAILABLE_RECORD_ICON, recordFacts, recordTarget } from "../records";
import type { ConcernLink } from "../validation";

/** Where a record opens for this reader: its sheet over the current page in the active academy, otherwise its page. */
function useRecordOpen(academyId: string, record: ConcernLink) {
  const { activeAcademy, academies } = useAuth();
  const academy = academies.find((item) => item.id === academyId) ?? null;
  const openSheet = useOpenSheet();
  const target = recordTarget(record);
  const href = academy && target ? staffAcademyHref(academy.slug, target.path) : undefined;
  const sheet = activeAcademy?.id === academyId ? target?.sheet : undefined;
  const onOpen = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!openSheet || !sheet || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openSheet(sheet, event.currentTarget);
  };
  return { academy, href, onOpen };
}

/**
 * One record as resolved for the reader. `inline` is the compact message card; `sheet` is the bordered card of the
 * concern's record strip, reusing the student and lesson cards where they exist. Unavailable records say so and open
 * nothing. `onRemove` adds a remove button (unsent selections).
 */
export function RecordCard({ academyId, record, variant, onRemove, className }: {
  academyId: string; record: ConcernLink; variant: "inline" | "sheet"; onRemove?: () => void; className?: string;
}) {
  const { academy, href, onOpen } = useRecordOpen(academyId, record);
  const available = record.label !== null;
  const title = record.label ?? "Unavailable record";
  const facts = available ? recordFacts(record) : RECORD_KIND_LABELS[record.kind];
  const icon = available ? RECORD_KIND_ICONS[record.kind] : UNAVAILABLE_RECORD_ICON;
  const remove = onRemove && <Button type="button" size="icon-xs" variant="ghost" aria-label={`Remove ${title}`} onClick={onRemove}>
    <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" /></Button>;

  if (variant === "inline") {
    const body = <>
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground"><HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-4" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-sm font-medium", !available && "text-muted-foreground")} dir="auto">{title}</span>
        <span className="block truncate text-xs text-muted-foreground" dir="auto">{facts}</span>
      </span>
    </>;
    const box = "flex w-full max-w-76 min-w-0 items-center gap-2.5 rounded-lg border bg-muted/40 p-2 text-start";
    if (href && !onRemove) return <Link href={href} onClick={onOpen} className={cn(box, "outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", className)}>
      {body}<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>;
    return <div className={cn(box, className)}>{body}{remove}</div>;
  }

  const fallback = <Card className={cn("h-full gap-2.5 rounded-xl p-4", cardVariant("border"), className)}>
    <div className="flex min-w-0 items-center justify-between gap-3">
      <h3 dir="auto" className={cn("min-w-0 truncate font-heading text-lg leading-tight font-semibold", !available && "text-muted-foreground")}>{title}</h3>
      {href && <Button asChild variant="outline" size="xs" className="shrink-0">
        <Link href={href} onClick={onOpen}>Open<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} data-icon="inline-end" aria-hidden="true" /></Link>
      </Button>}
      {remove}
    </div>
    <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
      <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" /><span className="truncate" dir="auto">{facts}</span>
    </span>
  </Card>;
  if (!available || !academy || !record.destination || onRemove) return fallback;
  return <EntityCard academyId={academyId} record={record} href={href} onOpen={onOpen} fallback={fallback} className={className} academy={academy} />;
}

/** Student and lesson records reuse their own cards, read fresh with the reader's permissions. */
function EntityCard({ academy, record, href, onOpen, fallback, className }: {
  academyId: string; academy: NonNullable<ReturnType<typeof useRecordOpen>["academy"]>; record: ConcernLink; href?: string;
  onOpen: (event: MouseEvent<HTMLAnchorElement>) => void; fallback: ReactNode; className?: string;
}) {
  const id = record.destination!;
  if (record.kind === "student") return <StudentReferenceCard academy={academy} recordId={id} level={record.info ?? ""} href={href} onOpen={onOpen} fallback={fallback} className={cn("h-full", className)} />;
  if (record.kind === "content_lesson") return <LessonReferenceCard academyId={academy.id} lessonId={id} href={href} onOpen={onOpen} fallback={fallback} className={cn("h-full", className)} />;
  return fallback;
}
