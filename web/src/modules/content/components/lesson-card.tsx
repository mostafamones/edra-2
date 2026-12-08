import type { ComponentProps, MouseEvent, ReactNode } from "react";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, AssignmentsIcon, LockIcon, Mortarboard01Icon, Note01Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cardVariant, type CardVariant } from "@/components/shared/card-variant";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { useLessonTypes } from "../field-actions";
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

/** A lesson in one compact card, like the student card: status, type, labels, description, course and material. `meta` ends the facts line; `onOpen` handles the Open link's click. */
export function LessonDetailsCard({ academyId, lesson, document = lesson.draft, programLabel, labelIds, href, onOpen, expandLabels, meta: extra, variant, className, ...props }: {
  academyId: string; lesson: ContentLesson; document?: ContentDocument; programLabel: string; labelIds: string[]; href?: string; onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void; expandLabels?: boolean; meta?: ReactNode; variant?: CardVariant;
} & Omit<ComponentProps<typeof Card>, "children">) {
  const summary = materialSummary(document.items);
  const prerequisites = document.prerequisites?.length ?? 0;
  const meta = "inline-flex items-center gap-1.5";
  const types = useLessonTypes(academyId).data ?? [];

  return <Card className={cn("gap-2.5 rounded-xl p-4 shadow-none", cardVariant(variant), className)} {...props}>
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <LessonStatusSquare lesson={lesson} />
        <h3 dir="auto" className="min-w-0 truncate font-heading text-lg leading-tight font-semibold">{document.title || "Untitled lesson"}</h3>
        {/* Version, type and labels sit together at the labels button's height. */}
        <div className="flex shrink-0 items-center gap-1 *:data-[slot=badge]:h-6 *:data-[slot=button]:h-6">
          {lesson.published_revision > 0 && <Badge variant="secondary" className="tabular-nums">v{lesson.published_revision}</Badge>}
          <LessonClassBadges value={document} types={types} />
          {expandLabels && (lesson.published_revision > 0 || document.typeId) && <Separator orientation="vertical" className="mx-1 h-4 data-vertical:self-auto" />}
          <LessonLabels academyId={academyId} lessonId={lesson.id} labelIds={labelIds} expanded={expandLabels} />
        </div>
      </div>
      {href && <Button asChild variant="outline" size="xs" className="shrink-0">
        <Link href={href} onClick={onOpen}>Open<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} data-icon="inline-end" aria-hidden="true" /></Link>
      </Button>}
    </div>
    {document.description && <p dir="auto" className="line-clamp-2 text-sm text-muted-foreground">{document.description}</p>}
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <span className={meta}><HugeiconsIcon icon={Mortarboard01Icon} size={16} strokeWidth={1.5} aria-hidden="true" /><span dir="auto">{programLabel}</span></span>
      {MATERIALS.filter(({ key }) => summary[key].length > 0).map(({ key, icon, label }) => <span key={key} className={`${meta} tabular-nums`} title={`${summary[key].length} ${label}`}>
        <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} aria-hidden="true" />{summary[key].length}<span className="sr-only"> {label}</span>
      </span>)}
      {prerequisites > 0 && <span className={`${meta} tabular-nums`} title={`${prerequisites} ${prerequisites === 1 ? "prerequisite" : "prerequisites"}`}>
        <HugeiconsIcon icon={LockIcon} size={16} strokeWidth={1.5} aria-hidden="true" />{prerequisites}<span className="sr-only"> {prerequisites === 1 ? "prerequisite" : "prerequisites"}</span>
      </span>}
      {extra}
    </div>
  </Card>;
}
