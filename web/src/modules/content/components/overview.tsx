import { HugeiconsIcon } from "@hugeicons/react";
import { AssignmentsIcon, LockIcon, Note01Icon } from "@hugeicons/core-free-icons";
import { formatAcademyLong } from "@/lib/academy-time";
import { Badge } from "@/components/ui/badge";
import type { ContentDetail } from "../data";
import { materialSummary, STATE_LABELS, type ContentDocument } from "../types";
import { KIND_ICONS } from "./kind-icon";

const MATERIALS = [
  { key: "videos", icon: KIND_ICONS.explanation, label: "Videos" },
  { key: "assignments", icon: AssignmentsIcon, label: "Assignments" },
  { key: "exams", icon: Note01Icon, label: "Exams" },
  { key: "files", icon: KIND_ICONS.document, label: "Files" },
] as const;

/** The unit at a glance: status, where it belongs, its material and when it last changed. */
export function UnitOverview({ detail, document }: { detail: ContentDetail; document: ContentDocument }) {
  const { unit, programLabel, revisions } = detail;
  const summary = materialSummary(document.items);
  const publishedAt = revisions[0]?.published_at;
  const facts = [
    { label: "Course", value: programLabel },
    { label: "Access", value: `${document.accessDays} ${document.accessDays === 1 ? "day" : "days"}` },
    { label: "Updated", value: formatAcademyLong(unit.updated_at) },
    ...(publishedAt ? [{ label: "Last published", value: formatAcademyLong(publishedAt) }] : []),
  ];
  return <div className="flex flex-col gap-6">
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 dir="auto" className="min-w-0 break-words text-lg font-semibold">{document.title || "Untitled unit"}</h3>
        {unit.published_revision > 0 && <Badge variant="secondary" className="tabular-nums">v{unit.published_revision}</Badge>}
        <Badge variant={unit.state === "published" ? "default" : "secondary"}>{STATE_LABELS[unit.state]}</Badge>
        {unit.state === "published" && unit.version !== unit.published_version && <Badge variant="outline">Unpublished changes</Badge>}
      </div>
      {document.description && <p dir="auto" className="text-sm whitespace-pre-line text-muted-foreground">{document.description}</p>}
    </div>
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
      {facts.map(fact => <div key={fact.label} className="flex min-w-0 flex-col gap-0.5">
        <dt className="text-xs text-muted-foreground">{fact.label}</dt>
        <dd className="break-words">{fact.value}</dd>
      </div>)}
    </dl>
    <ul aria-label="Material" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {MATERIALS.map(({ key, icon, label }) => <li key={key} className="flex flex-col gap-1 rounded-lg border px-3 py-2.5">
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />{label}</span>
        <span className="text-lg font-semibold tabular-nums">{summary[key].length}</span>
      </li>)}
    </ul>
    {(document.prerequisites?.length ?? 0) > 0 && <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
      <HugeiconsIcon icon={LockIcon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
      {document.prerequisites!.length} {document.prerequisites!.length === 1 ? "prerequisite" : "prerequisites"}
    </p>}
  </div>;
}
