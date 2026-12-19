import Link from "@/components/shared/link";
import { IconArrowLeft, IconLoader2 } from "@/components/shared/icons";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useStudentListReturn } from "@/components/shared/student-list-return";
import { BreadcrumbTitle } from "@/components/shared/breadcrumb-title";

import type { ExamSource, FinalizationReason } from "../../types";
import type { StudentExamOverviewData } from "../overview.server";
import type { StudentExamAcademy, StudentExamAction } from "../types";
import { StudentExamEntry } from "./entry";
import { StudentExamNotice } from "./notice";
import { StudentExamRefresh } from "./refresh";
import { StudentExamReviewSection } from "./review";
import { StudentExamStatus } from "./status";
import { StudentExamTime, formatDuration } from "./time";

const REASONS: Record<FinalizationReason, string> = {
  submitted: "Submitted by you",
  timer: "Time ran out",
  kicked: "Ended after leaving the exam",
  window_closed: "Exam window closed",
  physical: "Paper submission",
};

const SOURCES: Record<ExamSource, string> = { online: "Online", physical: "On paper" };

/**
 * One exam's overview: instructions, duration, availability and the student's own attempt,
 * submission and official total, then (EDRA-235) the read-only answers and solutions once the
 * server qualifies them. Start or Resume sits with the timing facts. Opening it never starts the timer.
 */
export function StudentExamOverviewPage({ academy, data }: { academy: StudentExamAcademy; data: StudentExamOverviewData }) {
  if (data.kind === "access") return <Shell slug={academy.slug}><StudentExamNotice access={data.access} /></Shell>;
  if (data.kind === "notice") return <Shell slug={academy.slug}><StudentExamNotice message={data.message} /></Shell>;
  const { exam, review, failure, processing, awaiting, closing } = data;
  const enterable = exam.action === "start" || exam.action === "resume";
  return (
    <Shell slug={academy.slug}>
      <BreadcrumbTitle title={exam.title} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 text-2xl font-semibold tracking-tight break-words">{exam.title}</h1>
        <StudentExamStatus action={exam.action} />
      </div>
      <Card>
        <CardContent className="flex flex-col gap-5">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            {exam.timeLimitMinutes !== null && <Detail label="Duration">{formatDuration(exam.timeLimitMinutes)}</Detail>}
            {exam.availability && <Availability {...exam.availability} />}
            {exam.attempt && <Detail label="Started"><StudentExamTime value={exam.attempt.startedAt} /></Detail>}
            {exam.attempt?.deadline && <Detail label="Your deadline"><StudentExamTime value={exam.attempt.deadline} /></Detail>}
          </dl>
          {enterable && <StudentExamEntry academyId={academy.id} examId={exam.examId} resume={exam.action === "resume"} />}
          {!enterable && !exam.submission && !processing && STATES[exam.action] && <p className="text-sm font-medium">{STATES[exam.action]}</p>}
        </CardContent>
      </Card>
      {exam.instructions && (
        <section aria-labelledby="exam-instructions" className="flex flex-col gap-2">
          <h2 id="exam-instructions" className="font-heading text-lg font-medium">Instructions</h2>
          <p className="max-w-prose whitespace-pre-wrap text-sm leading-6 break-words">{exam.instructions}</p>
        </section>
      )}
      {processing && <Alert role="status"><IconLoader2 className="animate-spin" aria-hidden="true" /><AlertTitle>Processing your submission</AlertTitle></Alert>}
      {exam.submission && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Submission
              {exam.result?.corrected && <Badge variant="secondary">Corrected</Badge>}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <Detail label="Score">
                {exam.result ? <span className="text-lg font-semibold tabular-nums">{exam.result.total} / {exam.result.maxScore}</span> : "Awaiting result"}
              </Detail>
              {exam.result && <Detail label={exam.result.when.label}><StudentExamTime value={exam.result.when.value} /></Detail>}
              <Detail label="Submitted"><StudentExamTime value={exam.submission.submittedAt} /></Detail>
              <Detail label="Ended by">{REASONS[exam.submission.reason]}</Detail>
              <Detail label="Source">{SOURCES[exam.submission.source]}</Detail>
            </dl>
          </CardContent>
        </Card>
      )}
      {review && <Review academyId={academy.id} examId={exam.examId} published={!!exam.result} review={review} />}
      {(exam.submission || processing) && (
        <StudentExamRefresh poll={awaiting} refreshAt={closing} serverNow={exam.serverNow}
          failure={failure ? "Answers and solutions couldn’t be loaded." : undefined} />
      )}
    </Shell>
  );
}

/** Why there is nothing to start, for exams the student hasn't submitted. */
const STATES: Partial<Record<StudentExamAction, string>> = {
  not_yet_open: "This exam hasn’t opened yet",
  no_new_starts: "This exam is closed to new starts",
  ineligible: "This exam isn’t available to you",
  unavailable: "This exam is unavailable",
};

/** Released review, or why it is not available yet. Failures are reported by StudentExamRefresh. */
function Review({ academyId, examId, published, review }: { academyId: string; examId: string; published: boolean; review: NonNullable<Extract<StudentExamOverviewData, { kind: "exam" }>["review"]> }) {
  if (review.status === "available") return <StudentExamReviewSection academyId={academyId} examId={examId} review={review.data} />;
  return (
    <Card>
      <CardHeader><CardTitle>Answers and solutions</CardTitle></CardHeader>
      <CardContent className="text-sm font-medium">
        {review.reason === "awaiting_closure" ? (
          <p>Available after the exam closes{review.closesAt && <> at <StudentExamTime value={review.closesAt} /></>}{!published && " and your result is published"}.</p>
        ) : <p>Available after your result is published.</p>}
      </CardContent>
    </Card>
  );
}

/** Opening and closing times; the scheduled close stops new starts, the actual close ends the completion period. */
function Availability({ opensAt, label, at }: { opensAt: string; label: string; at: string }) {
  return (
    <>
      <Detail label="Opens"><StudentExamTime value={opensAt} /></Detail>
      <Detail label={label}><StudentExamTime value={at} /></Detail>
    </>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-medium">{children}</dd>
    </div>
  );
}

/** The detail page in the ordinary portal; Back returns to the list scope the student came from, else this academy's exams. */
function Shell({ slug, children }: { slug: string; children: React.ReactNode }) {
  const back = useStudentListReturn("exams", slug);
  return (
    <main className="page-shell max-w-4xl">
      <Button variant="ghost" size="sm" className="-ml-2 self-start" asChild>
        <Link href={back}><IconArrowLeft aria-hidden="true" />Exams</Link>
      </Button>
      {children}
    </main>
  );
}
