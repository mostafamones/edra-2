import { useNewNote } from "@/modules/notes";
import { HugeiconsIcon } from "@hugeicons/react";
import { NoteAddIcon } from "@hugeicons/core-free-icons";
import { useState, type ReactNode } from "react";
import { ScoreDistribution, type Breakdown } from "@/components/shared/assessment/workspace/distribution";
import { OverviewContent } from "@/components/shared/assessment/workspace/overview";
import { WorkspaceSkeleton } from "@/components/shared/assessment/workspace/page";
import type { PartRow } from "@/components/shared/assessment/workspace/parts";
import { TopStudentsCard, type RankedStudent } from "@/components/shared/assessment/workspace/top-students";
import { WorkspaceView } from "@/components/shared/assessment/workspace/view";
import { IconArchive } from "@/components/shared/icons";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import type { AcademyEntry } from "@/modules/academies";
import type { AssessmentDetails } from "../details";
import { TYPE_ROUTES } from "../types";
import { LifecycleDialog, type PendingLifecycle } from "./lifecycle";
import { AssessmentNotes } from "./notes";
import { AssessmentRecordFacts } from "./record-facts";
import { AssessmentRecordLabels } from "./record-labels";

type Props = {
  academy: AcademyEntry;
  details: AssessmentDetails;
  permissions: { edit: boolean; editStructure: boolean; archive: boolean; mark: boolean; close?: boolean };
  badge: ReactNode;
  setup: ReactNode;
  more: (edit: ReactNode, archive: ReactNode) => ReactNode;
  parts: PartRow[];
  progress: { label: string; value: string; sub: string | null; pending?: boolean };
  totals: number[];
  ranked?: RankedStudent[];
  groups?: Pick<Breakdown, "questions" | "parts">;
  loaded: boolean;
  loading: boolean;
  retry?: () => void;
};

const percent = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

export function AssessmentRecord({ academy, details, permissions, badge, setup, more,
  parts, progress, totals, ranked, groups, loaded, loading, retry }: Props) {
  const { type, value } = details;
  const [pending, setPending] = useState<PendingLifecycle | null>(null);
  const newNote = useNewNote();
  if (loading && !loaded) return <WorkspaceSkeleton label={`Loading ${type}`} />;
  const max = details.type === "exam" ? details.value.effectiveMaxScore : details.value.maxScore;
  const scores = Number(max) > 0 ? totals.map(total => total / Number(max) * 100) : [];
  const average = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null;
  const note = newNote && value.yearOpen && !value.archivedAt ? <DropdownMenuItem onSelect={() => newNote({ record: { kind: type, id: value.id, label: value.title } })}>
    <HugeiconsIcon icon={NoteAddIcon} strokeWidth={1.5} aria-hidden="true" />Add note</DropdownMenuItem> : null;
  const closeFirst = type === "assignment" && permissions.close && !permissions.archive;
  return (
    <WorkspaceView noun={type} route={TYPE_ROUTES[type]} id={value.id} title={value.title} description={value.instructions}
      labels={<AssessmentRecordLabels academy={academy} type={type} id={value.id} />}
      badge={badge}
      meta={onStudents => <AssessmentRecordFacts details={details} onStudents={onStudents} />}
      mark={permissions.mark} canEdit={permissions.edit} editInMenu={!permissions.editStructure}
      more={edit => <>
        <AssessmentNotes academyId={academy.id} details={details} />
        {more(edit || note ? <>{edit}{note}</> : null, permissions.archive || closeFirst ? (
          <DropdownMenuItem variant="destructive" disabled={!permissions.archive}
            onSelect={() => setPending({ item: { type, id: value.id }, version: value.version, action: "archive", opener: null })}>
            <IconArchive />Archive
            {closeFirst && <span className="ml-auto text-xs text-muted-foreground">Close first</span>}
          </DropdownMenuItem>
        ) : null)}
        <LifecycleDialog academyId={academy.id} pending={pending} onClose={() => setPending(null)} />
      </>}
      yearOpen={value.yearOpen} archived={value.archivedAt !== null} ready={value.ready} setup={setup}
      overview={layout => (
        <OverviewContent layout={layout} parts={parts} ready={value.ready} loaded={loaded} retry={retry}
          topStudents={value.ready && (ranked !== undefined || loading) ? (
            <TopStudentsCard students={ranked} maxScore={max} loading={loading} onViewAll={() => layout.showStudents()} />
          ) : undefined}
          stats={[progress, { target: "overview", label: "Average", pending: loading,
            value: average === null ? "—" : `${percent.format(average)}%`, sub: average === null ? null : "Completed marks" }]}>
          {(scores.length > 0 || !!groups?.parts.length || !!groups?.questions.length) && (
            <ScoreDistribution scores={scores}
              onSelectRange={(min, max) => layout.showStudents({ kind: "range", min, max })}
              breakdown={groups && { ...groups,
                onSelect: (kind, id) => layout.showStudents({ kind, id, outcome: "lost" }) }} />
          )}
        </OverviewContent>
      )}
    />
  );
}
