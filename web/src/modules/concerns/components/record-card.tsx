import type { MouseEvent } from "react";
import { ArrowRight01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArtworkArt } from "@/components/shared/artwork/art";
import { findArtwork } from "@/lib/artwork";
import Link from "@/components/shared/link";
import { useOpenSheet } from "@/components/shared/sheet-stack";
import { Button } from "@/components/ui/button";
import { staffAcademyHref } from "@/lib/routing";
import { cn } from "@/lib/utils";
import { useAuth } from "@/modules/auth";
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
  return { href, onOpen };
}

/** Strip links show only the title, level and type icon or lesson artwork. */
export function RecordCard({ academyId, record, variant, onRemove, className }: {
  academyId: string; record: ConcernLink; variant: "inline" | "strip"; onRemove?: () => void; className?: string;
}) {
  const { href, onOpen } = useRecordOpen(academyId, record);
  const available = record.label !== null;
  const title = record.label ?? "Unavailable record";
  const strip = variant === "strip";
  const facts = strip ? record.level : available ? recordFacts(record) : RECORD_KIND_LABELS[record.kind];
  const icon = available ? RECORD_KIND_ICONS[record.kind] : UNAVAILABLE_RECORD_ICON;
  const artwork = available && record.kind === "content_lesson" && findArtwork(record.artwork);
  const body = <>
    {artwork ? <ArtworkArt variant="tile" className="size-8 shrink-0 rounded-md" artwork={artwork.id} color={record.artworkColor} aria-hidden="true" />
      : <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
          <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
        </span>}
    <span className="min-w-0 flex-1">
      <span className={cn("block truncate text-sm font-medium", !available && "text-muted-foreground")} dir="auto">{title}</span>
      {facts && <span className="block truncate text-xs text-muted-foreground" dir="auto">{facts}</span>}
    </span>
  </>;
  const box = cn("flex w-full min-w-0 items-center gap-2.5 rounded-lg border bg-muted/40 p-2 text-start", strip ? "h-full" : "max-w-76", className);
  if (href && !onRemove) return <Link href={href} onClick={onOpen} title={title} className={cn(box, "outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring")}>
    {body}{!strip && <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
  </Link>;
  return <div className={box}>{body}{onRemove && <Button type="button" size="icon-xs" variant="ghost" aria-label={`Remove ${title}`} onClick={onRemove}>
    <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" /></Button>}</div>;
}
