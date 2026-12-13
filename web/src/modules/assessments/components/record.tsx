import { useState, type ReactNode } from "react";
import { ClipboardCheckIcon, UserAccountIcon, UserGroupIcon } from "@hugeicons/core-free-icons";
import { AudienceFact } from "@/components/shared/assessment/workspace/audience";
import { ScoreDistribution, type Breakdown } from "@/components/shared/assessment/workspace/distribution";
import { useAudienceNames } from "@/components/shared/assessment/workspace/names";
import { OverviewContent } from "@/components/shared/assessment/workspace/overview";
import type { PartRow } from "@/components/shared/assessment/workspace/parts";
import { WorkspaceView } from "@/components/shared/assessment/workspace/view";
import { IconArchive } from "@/components/shared/icons";
import { RecordFact } from "@/components/shared/record-fact";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatScore } from "@/lib/score";
import type { AcademyEntry } from "@/modules/academies";
import type { AssessmentDetails } from "../details";
import { TYPE_ROUTES } from "../types";
import { LifecycleDialog, type PendingLifecycle } from "./lifecycle";
import { AssessmentRecordLabels } from "./record-labels";

type Props = {
  academy: AcademyEntry;
  details: AssessmentDetails;
  permissions: { edit: boolean; editStructure: boolean; archive: boolean; mark: boolean; close?: boolean };
  badge: ReactNode;
  timing: ReactNode;
  schedule?: ReactNode;
  students: ReactNode;
  setup: ReactNode;
  more: (edit: ReactNode) => ReactNode;
  parts: PartRow[];
  progress: { label: string; value: string; sub: string | null; pending?: boolean };
  totals: number[];
  groups?: Pick<Breakdown, "questions" | "parts">;
  loaded: boolean;
  loading: boolean;
  retry?: () => void;
};

const percent = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

export function AssessmentRecord({ academy, details, permissions, badge, timing, schedule, students, setup, more,
  parts, progress, totals, groups, loaded, loading, retry }: Props) {
  const { type, value } = details;
  const names = useAudienceNames(academy.id);
  const [pending, setPending] = useState<PendingLifecycle | null>(null);
  const max = details.type === "exam" ? details.value.effectiveMaxScore : details.value.maxScore;
  const authored = details.type === "exam" ? details.value.maxScore : details.value.authoredMaxScore;
  const scores = Number(max) > 0 ? totals.map(total => total / Number(max) * 100) : [];
  const average = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null;
  const closeFirst = type === "assignment" && permissions.close && !permissions.archive;
  return (
    <WorkspaceView noun={type} route={TYPE_ROUTES[type]} id={value.id} title={value.title} description={value.instructions}
      createdAt={value.createdAt} labels={<AssessmentRecordLabels academy={academy} type={type} id={value.id} />}
      badge={badge}
      meta={<>
        <RecordFact icon={UserGroupIcon} label="Audience"><AudienceFact value={value} names={names} /></RecordFact>
        {timing}
        <RecordFact icon={ClipboardCheckIcon} label="Total marks">
          {formatScore(max)}{authored && Number(authored) !== Number(max) && ` of ${formatScore(authored)} authored`}
        </RecordFact>
        <RecordFact icon={UserAccountIcon} label="Students">{students}</RecordFact>
        {schedule}
      </>}
      mark={permissions.mark} canEdit={permissions.edit} editInMenu={!permissions.editStructure} more={more}
      archive={(permissions.archive || closeFirst) && <>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="outline" size="icon-sm" aria-label="Archive" aria-disabled={!permissions.archive}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
              onClick={event => {
                if (permissions.archive) setPending({ item: { type, id: value.id }, version: value.version, action: "archive", opener: event.currentTarget });
              }}><IconArchive /></Button>
          </TooltipTrigger>
          <TooltipContent>{closeFirst ? "Close this assignment before archiving it." : "Archive"}</TooltipContent>
        </Tooltip>
        <LifecycleDialog academyId={academy.id} pending={pending} onClose={() => setPending(null)} />
      </>}
      yearOpen={value.yearOpen} archived={value.archivedAt !== null} ready={value.ready} setup={setup}
      overview={layout => (
        <OverviewContent layout={layout} parts={parts} ready={value.ready} loaded={loaded} retry={retry}
          stats={[progress, { target: "overview", label: "Average", pending: loading,
            value: average === null ? "—" : `${percent.format(average)}%`, sub: average === null ? null : "Completed marks" }]}>
          {(scores.length > 0 || !!groups?.parts.length || !!groups?.questions.length) && (
            <ScoreDistribution scores={scores} breakdown={groups && { ...groups,
              onSelect: (kind, id) => layout.showStudents({ kind, id, outcome: "lost" }) }} />
          )}
        </OverviewContent>
      )}
    />
  );
}
