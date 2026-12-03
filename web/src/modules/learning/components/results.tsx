import { Badge } from "@/components/ui/badge";
import { formatAcademyDateTime } from "@/lib/academy-time";

import type { LearningResultsData } from "../server";
import { AcademySections, ItemRow } from "./section";

const KIND = { assignment: "Assignment", exam: "Exam" } as const;

/** Official current-year results: the latest announced total, and assignment feedback where announced with it. */
export function LearningResults({ data: { scope, groups, academies } }: { data: LearningResultsData }) {
  return (
    <AcademySections title="Results" section="results" empty="No results" groups={groups} scope={scope} academies={academies}>
      {(item) => (
        <ItemRow key={`${item.kind}:${item.id}`} href={item.href} title={item.title}
          badge={<span className="shrink-0 font-heading text-lg font-semibold tabular-nums">{item.total}<span className="text-sm font-normal text-muted-foreground"> / {item.maxScore}</span></span>}
          meta={<>
            <span>{KIND[item.kind]}</span>
            <span>Announced <time dateTime={item.publishedAt}>{formatAcademyDateTime(item.publishedAt)}</time></span>
            {item.correctedAt && <Badge variant="secondary">Corrected <time dateTime={item.correctedAt}>{formatAcademyDateTime(item.correctedAt)}</time></Badge>}
          </>}>
          {item.feedback && <p className="whitespace-pre-line text-sm">{item.feedback}</p>}
        </ItemRow>
      )}
    </AcademySections>
  );
}
