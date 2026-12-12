import { useState } from "react";
import { cardVariant } from "@/components/shared/card-variant";
import { IconChevronLeft, IconChevronRight } from "@/components/shared/icons";

import { StudentPreview } from "@/components/shared/assessment/student-preview";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { StudentAssignmentPart, UploadPrompts } from "../../student/components/part";
import { assignmentSteps, StudentAssignmentQuestions } from "../../student/components/questions";
import type { Answers, EditorDocument, EditorPart } from "../../student/types";
import type { AssignmentFormValues } from "../../validation";

/** Student-facing parts only: prompts, choice labels and positions, never keys or marks. Legacy parts have nothing to answer online. */
export function previewParts(parts: AssignmentFormValues["parts"]): EditorPart[] {
  return parts.flatMap((part, p) => part.kind === "legacy" ? [] : [{
    id: `part-${p}`, title: part.title, instructions: part.instructions, kind: part.kind,
    ...(part.responseMode && { responseMode: part.responseMode }),
    questions: part.kind === "file_upload" && !part.responseMode ? [] : part.questions.map((question, q) => ({
      id: `question-${p}-${q}`, number: q + 1, prompt: part.kind === "answer_sheet" ? "" : question.prompt,
      choices: question.choices.map((choice, c) => ({ id: `choice-${p}-${q}-${c}`, position: c + 1, label: part.kind === "answer_sheet" ? "" : choice.label })),
    })),
  }]);
}

/** The assignment as a student works through it online; choices stay in this preview. */
export function AssignmentStudentPreview({ values }: { values: AssignmentFormValues }) {
  return <StudentPreview><AssignmentPreviewPage values={values} /></StudentPreview>;
}

function AssignmentPreviewPage({ values }: { values: AssignmentFormValues }) {
  const parts = previewParts(values.parts ?? []);
  const doc = { parts, files: [] } as unknown as EditorDocument;
  const steps = assignmentSteps(parts);
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<Answers>({});
  const step = steps[current];
  return (
    <div className="grid gap-4 md:h-full md:grid-cols-[16rem_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] md:gap-0">
      <aside className="min-h-0">
        <StudentAssignmentQuestions className="md:rounded-none md:border-y-0 md:border-s-0"
          steps={steps} current={current} doc={doc} answers={answers} conflicts={{}} onSelect={setCurrent} />
      </aside>
      <div className="min-h-0 min-w-0 md:overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6 md:px-8">
          <h1 className="text-2xl font-semibold tracking-tight">{values.title?.trim() || "Untitled assignment"}</h1>
          {values.instructions?.trim() && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{values.instructions}</p>}
          {step ? (
            <Card className={cn(cardVariant("border"), "px-5")}>
              <h2 className="text-sm font-medium">{step.part.title}</h2>
              <UploadPrompts part={step.part} />
              {step.question
                ? <StudentAssignmentPart part={{ ...step.part, questions: [step.question] }} answers={answers} conflicts={{}}
                    onChoose={(questionId, choiceId) => setAnswers((previous) => ({ ...previous, [questionId]: choiceId }))} onResolve={() => undefined} />
                : step.part.instructions && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{step.part.instructions}</p>}
            </Card>
          ) : <p role="status">No parts yet.</p>}
          <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="outline" disabled={current <= 0} onClick={() => setCurrent(current - 1)}><IconChevronLeft />Previous</Button>
            <Button type="button" variant="outline" disabled={current >= steps.length - 1} onClick={() => setCurrent(current + 1)}>Next<IconChevronRight /></Button>
          </div>
        </div>
      </div>
    </div>
  );
}
