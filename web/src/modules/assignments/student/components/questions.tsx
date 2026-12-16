import { cardVariant } from "@/components/shared/card-variant";
import { IconAlertTriangle, IconFileText, IconFileUpload } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { writtenModeOf, type Answers, type EditorDocument, type EditorPart } from "../types";

/** One page of the editor: a single choice question, or a whole Written Work (or empty) part. */
export type Step = { part: EditorPart; question: EditorPart["questions"][number] | null };

export function assignmentSteps(parts: EditorPart[]): Step[] {
  return parts.flatMap<Step>((part) => part.kind === "file_upload" || part.questions.length === 0
    ? [{ part, question: null }]
    : part.questions.map((question) => ({ part, question })));
}

type Props = { steps: Step[]; current: number; doc: EditorDocument; answers: Answers; conflicts: Answers; onSelect: (index: number) => void; status?: React.ReactNode; header?: React.ReactNode; className?: string };

/** The question map, grouped by part: current, answered, unanswered and conflicting at a glance. */
export function StudentAssignmentQuestions({ steps, current, doc, answers, conflicts, onSelect, status, header, className }: Props) {
  const done = (step: Step) => step.question
    ? Boolean(answers[step.question.id])
    : writtenModeOf(step.part) === "text"
      ? step.part.questions.some((question) => (answers[question.id] ?? "").trim() !== "")
      : doc.files.some((file) => file.partId === step.part.id && file.state === "complete");
  const total = steps.filter((step) => step.question).length;
  const answered = steps.filter((step) => step.question && done(step)).length;
  return (
    <Card className={cn(cardVariant("border"), "h-full gap-0 rounded-b-none border-b-0 py-0", className)}>
      {header && <div className="border-b p-4">{header}</div>}
      <nav aria-label="Questions" className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {total > 0 && <p className="text-sm"><span className="font-medium">Answered</span> <span className="text-muted-foreground tabular-nums">{answered} / {total}</span></p>}
        {doc.parts.map((part, partIndex) => {
          const entries = steps.map((step, index) => ({ step, index })).filter(({ step }) => step.part.id === part.id);
          if (entries.length === 0) return null;
          return (
            <div key={part.id} className="flex flex-col gap-2">
              <h3 className="truncate text-xs font-medium text-muted-foreground">{part.title || `Part ${partIndex + 1}`}</h3>
              <ol className={cn("grid gap-1.5", entries[0].step.question ? "grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))]" : "grid-cols-1")}>
                {entries.map(({ step, index }) => {
                  const active = index === current;
                  const finished = done(step);
                  const text = writtenModeOf(step.part) === "text";
                  const conflict = (step.question ? [step.question] : step.part.questions).some((entry) => entry.id in conflicts);
                  const state = conflict ? "changed elsewhere" : finished ? (step.question || text ? "answered" : "uploaded") : step.question || text ? "unanswered" : "no files";
                  const name = step.question ? `Question ${step.question.number}` : step.part.title || "Written work";
                  return (
                    <li key={step.question?.id ?? step.part.id}>
                      <Button type="button" variant={active ? "default" : finished ? "secondary" : "outline"}
                        aria-current={active ? "step" : undefined} aria-label={`${name}, ${state}`}
                        className={cn("relative w-full tabular-nums", step.question && "aspect-square h-auto", !finished && !active && "border-dashed", conflict && "ring-2 ring-amber-500")}
                        onClick={() => onSelect(index)}>
                        {step.question ? step.question.number : text ? <><IconFileText aria-hidden="true" />Text</> : <><IconFileUpload aria-hidden="true" />Files</>}
                        {conflict && <IconAlertTriangle className="absolute -top-1 -left-1 size-3.5! rounded-full bg-background text-amber-600 dark:text-amber-400" aria-hidden="true" />}
                      </Button>
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </nav>
      {status && <div className="border-t px-4 py-3">{status}</div>}
    </Card>
  );
}
