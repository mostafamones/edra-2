import { useState, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, AssignmentsIcon, Edit02Icon, Image01Icon, LockIcon, Mortarboard01Icon, Note01Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cardVariant, type CardVariant } from "@/components/shared/card-variant";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ArtworkArt } from "@/components/shared/artwork/art";
import { ArtworkTilePicker, type ArtworkChoice } from "@/components/shared/artwork/tile-picker";
import { findArtwork } from "@/lib/artwork";
import { cn } from "@/lib/utils";
import { useLessonTypes } from "../field-actions";
import type { InheritedArtwork } from "../curriculum";
import { materialSummary, type ContentDocument, type ContentLesson } from "../types";
import { LessonClassBadges } from "./class-badges";
import { LessonStatusSquare } from "./status-square";
import { KIND_ICONS } from "./kind-icon";
import { LessonLabels } from "./lesson-labels";

const MATERIALS = [
  { key: "videos", icon: KIND_ICONS.explanation, label: "videos" },
  { key: "assignments", icon: AssignmentsIcon, label: "assignments" },
  { key: "exams", icon: Note01Icon, label: "exams" },
  { key: "files", icon: KIND_ICONS.document, label: "files" },
] as const;

/** The lesson's artwork on its card: its own, else what it follows from its sections. `banner` spans the card's top and fades into the title; `tile` sits beside it. */
export type LessonCardArtwork = {
  layout: "banner" | "tile"; inherited: InheritedArtwork | null; editable: boolean; onChange: (value: ArtworkChoice) => void;
  /** Shows the picker as the card mounts, e.g. when the lesson's menu sent the user here to choose artwork. */
  openOnMount?: boolean;
};

/** A lesson in one compact card, like the student card: status, type, labels, description, course and material. `meta` ends the facts line; `onOpen` handles the Open link's click. */
export function LessonDetailsCard({ academyId, lesson, document = lesson.draft, programLabel, labelIds, href, onOpen, expandLabels, meta: extra, actions, artwork, variant, className, ...props }: {
  academyId: string; lesson: ContentLesson; document?: ContentDocument; programLabel: string; labelIds: string[]; href?: string; onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void; expandLabels?: boolean; meta?: ReactNode;
  artwork?: LessonCardArtwork; variant?: CardVariant; actions?: ReactNode;
} & Omit<ComponentProps<typeof Card>, "children">) {
  const summary = materialSummary(document.items);
  const prerequisites = document.prerequisites?.length ?? 0;
  const types = useLessonTypes(academyId).data ?? [];
  const own = findArtwork(lesson.artwork) ? { artwork: lesson.artwork!, color: lesson.artwork_color ?? null } : null;
  const shown = artwork && (own ?? artwork.inherited);
  const banner = artwork?.layout === "banner" && shown;
  const tile = artwork?.layout === "tile" && shown;
  const change = artwork?.editable ? artwork : null;
  const compact = artwork?.layout === "banner";
  const meta = "inline-flex items-center gap-1.5";
  const plural = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;

  const details = <div className="flex min-w-0 flex-1 flex-col gap-2.5">
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <LessonStatusSquare lesson={lesson} />
        <h3 dir="auto" className="min-w-0 truncate font-heading text-lg leading-tight font-semibold">{document.title || "Untitled lesson"}</h3>
        {/* Version, type and labels sit together; badges keep their own height beside the labels button. */}
        <div className="flex shrink-0 items-center gap-1 *:data-[slot=button]:h-6">
          {lesson.published_revision > 0 && <Badge variant="secondary" className="tabular-nums">v{lesson.published_revision}</Badge>}
          <LessonClassBadges value={document} types={types} />
          {expandLabels && (lesson.published_revision > 0 || document.typeId) && <Separator orientation="vertical" className="mx-1 h-4 data-vertical:self-auto" />}
          <LessonLabels academyId={academyId} lessonId={lesson.id} labelIds={labelIds} expanded={expandLabels} />
        </div>
      </div>
      {(actions || href || (change && !shown)) && <div className="flex shrink-0 items-center gap-1">
        {actions}
        {/* Without artwork there is nothing to hover, so editors get a button, revealed with the card. */}
        {change && !shown && <span className="opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100 has-aria-expanded:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none">
          <ArtworkPicker own={own} onChange={change.onChange} openOnMount={change.openOnMount}>
            {(open, toggle) => <Tooltip delayDuration={500}><TooltipTrigger asChild>
              <Button type="button" variant="outline" size="icon-xs" aria-label={`Add artwork for ${lesson.draft.title}`} aria-haspopup="dialog" aria-expanded={open} onClick={toggle}>
                <HugeiconsIcon icon={Image01Icon} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </TooltipTrigger><TooltipContent>Add artwork</TooltipContent></Tooltip>}
          </ArtworkPicker>
        </span>}
        {href && <Button asChild variant="outline" size="xs" className="shrink-0">
          <Link href={href} onClick={onOpen}>Open<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} data-icon="inline-end" aria-hidden="true" /></Link>
        </Button>}
      </div>}
    </div>
    {/* The compact card puts its facts at the end of the description's last line; the full card keeps its facts line. */}
    {compact ? <div className="flex items-end justify-between gap-4">
      {document.description ? <p dir="auto" className="line-clamp-2 min-w-0 flex-1 text-sm text-muted-foreground">{document.description}</p> : <span />}
      <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
        <Fact icon={Mortarboard01Icon} label={programLabel} />
        {MATERIALS.filter(({ key }) => summary[key].length > 0).map(({ key, icon, label }) =>
          <Fact key={key} icon={icon} label={`${summary[key].length} ${label}`} count={summary[key].length} />)}
        {prerequisites > 0 && <Fact icon={LockIcon} label={plural(prerequisites, "prerequisite")} count={prerequisites} />}
        {extra}
      </div>
    </div> : <>
      {document.description && <p dir="auto" className="line-clamp-2 text-sm text-muted-foreground">{document.description}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span className={meta}><HugeiconsIcon icon={Mortarboard01Icon} size={16} strokeWidth={1.5} aria-hidden="true" /><span dir="auto">{programLabel}</span></span>
        {MATERIALS.filter(({ key }) => summary[key].length > 0).map(({ key, icon, label }) => <span key={key} className={`${meta} tabular-nums`} title={`${summary[key].length} ${label}`}>
          <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} aria-hidden="true" />{summary[key].length}<span className="sr-only"> {label}</span>
        </span>)}
        {prerequisites > 0 && <span className={`${meta} tabular-nums`} title={plural(prerequisites, "prerequisite")}>
          <HugeiconsIcon icon={LockIcon} size={16} strokeWidth={1.5} aria-hidden="true" />{prerequisites}<span className="sr-only"> {prerequisites === 1 ? "prerequisite" : "prerequisites"}</span>
        </span>}
        {extra}
      </div>
    </>}
  </div>;

  return <Card className={cn("group/card gap-2.5 rounded-xl p-4 dark:shadow-none", (banner || tile) && "relative isolate overflow-hidden", banner && "pt-20", tile && "flex-row gap-4", cardVariant(variant), className)} {...props}>
    {banner && <ArtworkArt artwork={shown.artwork} color={shown.color} aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-24 [mask-image:linear-gradient(to_bottom,black_30%,transparent)]" />}
    {banner && change && <HoverChange lesson={lesson} own={own} onChange={change.onChange} openOnMount={change.openOnMount} zone="absolute inset-x-0 top-0 h-20" className="items-center ps-4" />}
    {tile && <ArtworkArt artwork={shown.artwork} color={shown.color} variant="tile" className="-my-4 -ms-4 w-28 shrink-0 self-stretch sm:w-36">
      {change && <HoverChange lesson={lesson} own={own} onChange={change.onChange} openOnMount={change.openOnMount} zone="absolute inset-0" className="items-center justify-center" />}
    </ArtworkArt>}
    {details}
  </Card>;
}

/** A small fact as an icon (and count) whose tooltip names it. */
function Fact({ icon, label, count }: { icon: ComponentProps<typeof HugeiconsIcon>["icon"]; label: string; count?: number }) {
  return <Tooltip delayDuration={500}>
    <TooltipTrigger asChild>
      <span tabIndex={0} className="inline-flex items-center gap-1 rounded-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
        <HugeiconsIcon icon={icon} size={14} strokeWidth={1.5} aria-hidden="true" />{count !== undefined && <span aria-hidden="true">{count}</span>}<span className="sr-only">{label}</span>
      </span>
    </TooltipTrigger>
    <TooltipContent><span dir="auto">{label}</span></TooltipContent>
  </Tooltip>;
}

/** The compact picker for the lesson's own artwork, placed against its trigger; its first choice follows the sections again. */
function ArtworkPicker({ own, onChange, anchorClassName, openOnMount, children }: {
  own: ArtworkChoice | null; onChange: (value: ArtworkChoice) => void; anchorClassName?: string; openOnMount?: boolean; children: (open: boolean, toggle: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(!!openOnMount);
  const value: ArtworkChoice = own ?? { artwork: null, color: null };
  return (
    <ArtworkTilePicker value={value} open={open} onOpenChange={setOpen} noneLabel="Follow section" anchorClassName={anchorClassName}
      onChange={next => { if (next.artwork !== value.artwork || next.color !== value.color) onChange(next); }}>
      {children(open, () => setOpen(!open))}
    </ArtworkTilePicker>
  );
}

/** Covers the artwork (`zone`); hovering or focusing it shows Change, placed by `className`, which opens the picker. */
function HoverChange({ lesson, own, onChange, zone, className, openOnMount }: { lesson: ContentLesson; own: ArtworkChoice | null; onChange: (value: ArtworkChoice) => void; zone: string; className: string; openOnMount?: boolean }) {
  return (
    <ArtworkPicker own={own} onChange={onChange} anchorClassName={zone} openOnMount={openOnMount}>
      {(open, toggle) => <button type="button" aria-label={`Change artwork for ${lesson.draft.title}`} aria-haspopup="dialog" aria-expanded={open} onClick={toggle}
        className={cn("group/change flex size-full cursor-pointer rounded-[inherit] outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset", className)}>
        <span className="flex h-7 items-center gap-1.5 rounded-full bg-white/15 px-2.5 text-xs font-medium text-white opacity-0 backdrop-blur-sm transition-opacity group-hover/change:opacity-100 group-focus-visible/change:opacity-100 group-aria-expanded/change:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none">
          <HugeiconsIcon icon={Edit02Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />Change
        </span>
      </button>}
    </ArtworkPicker>
  );
}
