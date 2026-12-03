import type { ComponentProps } from "react";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, AssignmentsIcon, LockIcon, Mortarboard01Icon, Note01Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { materialSummary, STATE_LABELS, type ContentDocument, type ContentUnit } from "../types";
import { KIND_ICONS } from "./kind-icon";
import { UnitLabels } from "./unit-labels";

const MATERIALS = [
  { key: "videos", icon: KIND_ICONS.explanation, label: "videos" },
  { key: "assignments", icon: AssignmentsIcon, label: "assignments" },
  { key: "exams", icon: Note01Icon, label: "exams" },
  { key: "files", icon: KIND_ICONS.document, label: "files" },
] as const;

/** A unit in one compact card, like the student card: status, labels, description, course and material. */
export function UnitDetailsCard({ academyId, unit, document = unit.draft, programLabel, labelIds, href, className, ...props }: {
  academyId: string; unit: ContentUnit; document?: ContentDocument; programLabel: string; labelIds: string[]; href?: string;
} & Omit<ComponentProps<typeof Card>, "children">) {
  const summary = materialSummary(document.items);
  const prerequisites = document.prerequisites?.length ?? 0;
  const meta = "inline-flex items-center gap-1.5";

  return <Card className={cn("gap-2.5 rounded-xl p-4 shadow-none", className)} {...props}>
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <h3 dir="auto" className="min-w-0 truncate font-heading text-lg leading-tight font-semibold">{document.title || "Untitled unit"}</h3>
        {/* Status and labels sit together at the labels button's height. */}
        <div className="flex shrink-0 items-center gap-1">
          {unit.published_revision > 0 && <Badge variant="secondary" className="h-6 tabular-nums">v{unit.published_revision}</Badge>}
          <Badge variant={unit.state === "published" ? "default" : "secondary"} className="h-6">{STATE_LABELS[unit.state]}</Badge>
          {unit.state === "published" && unit.version !== unit.published_version && <Badge variant="outline" className="h-6">Unpublished changes</Badge>}
          <UnitLabels academyId={academyId} unitId={unit.id} labelIds={labelIds} />
        </div>
      </div>
      {href && <Button asChild variant="outline" size="xs" className="shrink-0">
        <Link href={href}>Open<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} data-icon="inline-end" aria-hidden="true" /></Link>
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
    </div>
  </Card>;
}
