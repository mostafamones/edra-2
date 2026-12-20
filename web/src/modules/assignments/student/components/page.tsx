import { cardVariant } from "@/components/shared/card-variant";
import Link from "@/components/shared/link";
import { IconAlertCircle } from "@/components/shared/icons";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatAcademyDateTime } from "@/lib/academy-time";
import { studentAcademyPath } from "@/lib/routing";
import { StudentMaterial } from "@/modules/content";
import { BreadcrumbTitle } from "@/components/shared/breadcrumb-title";

import type { StudentAssignmentData } from "../page.server";
import { blockedMessage } from "../errors";
import type { StudentAssignmentAcademy } from "../types";
import { StudentAssignmentEditor } from "./editor";

const time = (value: string) => <time dateTime={value}>{formatAcademyDateTime(value)}</time>;

/**
 * One assignment: instructions, receipt, the official result and earned answer videos, then the
 * editor while online work is allowed. Opening the page never creates a draft or selects a source.
 */
export function StudentAssignmentPage({ academy, data }: { academy: StudentAssignmentAcademy; data: StudentAssignmentData }) {
  return (
    <main className="page-shell max-w-none">
      {data.kind === "notice" ? (
        <Alert><IconAlertCircle aria-hidden="true" /><AlertTitle>{data.message}</AlertTitle></Alert>
      ) : (() => {
        const assignment = data.assignment;
        const lesson = assignment.lesson;
        const heading = (
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight break-words in-data-[slot=card]:text-base">{assignment.title}</h1>
            {lesson && <Link className="self-start text-sm text-muted-foreground underline-offset-4 hover:underline" href={studentAcademyPath(academy.slug, `lessons/${lesson.id}`)} crumb={lesson.title}>{lesson.title}</Link>}
          </div>
        );
        const badge = assignment.status.label !== "Not started" ? <Badge variant={assignment.status.tone} className="shrink-0">{assignment.status.label}</Badge> : null;
        // Without the editor there is no question card, so the instructions stay on the page.
        const instructions = assignment.instructions && (
          <section aria-labelledby="assignment-instructions" className="flex flex-col gap-2">
            <h2 id="assignment-instructions" className="font-heading text-lg font-medium">Instructions</h2>
            <p className="max-w-prose whitespace-pre-wrap text-sm leading-6 break-words">{assignment.instructions}</p>
          </section>
        );
        const intro = (
          <>
            {assignment.receipt && (
              <Card className={cardVariant("border")}>
                <CardHeader><CardTitle>Submission</CardTitle></CardHeader>
                <CardContent className="flex flex-col gap-3 text-sm">
                  {assignment.result
                    ? <p className="text-2xl font-semibold tabular-nums">{assignment.result.total} / {assignment.result.maxScore}</p>
                    : <p className="font-medium">Awaiting result</p>}
                  <p className="flex flex-wrap items-center gap-2 text-muted-foreground">
                    Submitted {time(assignment.receipt.submittedAt)}
                    {assignment.receipt.late && <Badge variant="outline">Late</Badge>}
                  </p>
                  {assignment.result?.feedback && <p className="whitespace-pre-wrap break-words">{assignment.result.feedback}</p>}
                </CardContent>
              </Card>
            )}
            {!assignment.receipt && assignment.result && (
              <Card className={cardVariant("border")}>
                <CardHeader><CardTitle>Result</CardTitle></CardHeader>
                <CardContent className="flex flex-col gap-2 text-sm">
                  <p className="text-2xl font-semibold tabular-nums">{assignment.result.total} / {assignment.result.maxScore}</p>
                  {assignment.result.feedback && <p className="whitespace-pre-wrap break-words">{assignment.result.feedback}</p>}
                </CardContent>
              </Card>
            )}
            {lesson && assignment.answerVideos.length > 0 && (
              <Card className={cardVariant("border")}>
                <CardHeader><CardTitle>Answer videos</CardTitle></CardHeader>
                <CardContent>
                  <ul className="flex flex-col gap-2">
                    {assignment.answerVideos.map((video) => (
                      <li key={video.id} className="flex items-center justify-between gap-3 rounded-md border p-3">
                        <span className="font-medium">{video.title}</span>
                        <StudentMaterial academyId={academy.id} lessonId={lesson.id} itemId={video.id} title={video.title} expiresAt={null} />
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}
          </>
        );
        return (
          <>
            <BreadcrumbTitle title={assignment.title} />
            {data.userId ? (
              <StudentAssignmentEditor key={JSON.stringify([academy.id, assignment.id, data.userId])} academyId={academy.id} assignmentId={assignment.id} userId={data.userId} dueAt={assignment.dueAt} heading={heading} badge={badge} intro={intro} instructions={assignment.instructions} />
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">{heading}{badge}</div>
                {instructions}
                {intro}
                {assignment.blockedReason && <Alert><IconAlertCircle aria-hidden="true" /><AlertTitle>{blockedMessage(assignment.blockedReason)}</AlertTitle></Alert>}
              </>
            )}
          </>
        );
      })()}
    </main>
  );
}
