import Link from "@/components/shared/link";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, AssignmentsIcon, Clock01Icon, LockIcon, Mortarboard01Icon, Note01Icon, UserMultipleIcon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { LabelOverflow, useLabels } from "@/modules/labels";
import { loadStaffUnitLearning } from "../progress/staff";
import { materialSummary, STATE_LABELS, type ContentDocument, type ContentUnit } from "../types";
import { KIND_ICONS } from "./kind-icon";

const MATERIALS = [
  { key: "videos", icon: KIND_ICONS.explanation, label: "videos" },
  { key: "assignments", icon: AssignmentsIcon, label: "assignments" },
  { key: "exams", icon: Note01Icon, label: "exams" },
  { key: "files", icon: KIND_ICONS.document, label: "files" },
] as const;

/** A unit in one compact card: status, labels, course, material and how unlocked students are progressing. Loads its own labels and progress, so it can be shown anywhere. */
export function UnitDetailsCard({ academyId, unit, document = unit.draft, programLabel, labelIds, href }: {
  academyId: string; unit: ContentUnit; document?: ContentDocument; programLabel: string; labelIds: string[]; href?: string;
}) {
  const published = unit.published_revision > 0;
  const learning = useQuery({ queryKey: ["content", academyId, "unit", unit.id, "learning"], queryFn: ({ signal }) => loadStaffUnitLearning(academyId, unit.id, signal), enabled: published });
  const labels = (useLabels(academyId, "content").data ?? []).filter(label => labelIds.includes(label.id));
  const summary = materialSummary(document.items);
  const prerequisites = document.prerequisites?.length ?? 0;
  const data = learning.data;
  const percent = data?.averageCompleted != null && data.total ? Math.round(data.averageCompleted / data.total * 100) : null;
  const meta = "inline-flex items-center gap-1.5";

  return <Card className="gap-2.5 rounded-xl p-4 shadow-none">
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-2">
          <h3 dir="auto" className="min-w-0 truncate font-heading text-lg leading-tight font-semibold">{document.title || "Untitled unit"}</h3>
          <div className="flex shrink-0 items-center gap-1">
            {published && <Badge variant="secondary" className="tabular-nums">v{unit.published_revision}</Badge>}
            <Badge variant={unit.state === "published" ? "default" : "secondary"}>{STATE_LABELS[unit.state]}</Badge>
            {unit.state === "published" && unit.version !== unit.published_version && <Badge variant="outline">Unpublished changes</Badge>}
          </div>
          <LabelOverflow labels={labels} className="min-w-0 flex-1" />
        </div>
        {document.description && <p dir="auto" className="line-clamp-2 text-sm text-muted-foreground">{document.description}</p>}
      </div>
      {href && <Button asChild variant="outline" size="xs" className="shrink-0">
        <Link href={href}>Open unit<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} data-icon="inline-end" aria-hidden="true" /></Link>
      </Button>}
    </div>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <span className={meta}><HugeiconsIcon icon={Mortarboard01Icon} size={16} strokeWidth={1.5} aria-hidden="true" /><span dir="auto">{programLabel}</span></span>
      <span className={meta}><HugeiconsIcon icon={Clock01Icon} size={16} strokeWidth={1.5} aria-hidden="true" />{document.accessDays} {document.accessDays === 1 ? "day" : "days"}</span>
      {MATERIALS.filter(({ key }) => summary[key].length > 0).map(({ key, icon, label }) => <span key={key} className={`${meta} tabular-nums`} title={`${summary[key].length} ${label}`}>
        <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} aria-hidden="true" />{summary[key].length}<span className="sr-only"> {label}</span>
      </span>)}
      {prerequisites > 0 && <span className={`${meta} tabular-nums`} title={`${prerequisites} ${prerequisites === 1 ? "prerequisite" : "prerequisites"}`}>
        <HugeiconsIcon icon={LockIcon} size={16} strokeWidth={1.5} aria-hidden="true" />{prerequisites}<span className="sr-only"> {prerequisites === 1 ? "prerequisite" : "prerequisites"}</span>
      </span>}
    </div>
    {published && <div className="flex flex-col gap-1.5 border-t pt-2.5">
      {learning.isPending ? <Skeleton className="h-4 w-56" aria-hidden="true" />
        : !data ? <p role="alert" className="text-xs text-destructive">Couldn’t load progress</p>
        : <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums text-muted-foreground">
          <span className={meta}><HugeiconsIcon icon={UserMultipleIcon} size={16} strokeWidth={1.5} aria-hidden="true" /><span className="font-medium text-foreground">{data.unlocked}</span> unlocked</span>
          <span><span className="font-medium text-foreground">{data.completed}</span> completed</span>
          {data.averageCompleted != null && <span>Avg <span className="font-medium text-foreground">{data.averageCompleted} / {data.total}</span> items</span>}
        </div>}
      {percent !== null && <Progress aria-label="Average progress" value={percent} className="h-1.5" />}
    </div>}
  </Card>;
}
