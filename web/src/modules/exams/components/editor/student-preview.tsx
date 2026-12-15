import { useState } from "react";
import { IconChevronLeft, IconChevronRight, IconClock } from "@/components/shared/icons";

import { StudentPreview } from "@/components/shared/assessment/student-preview";
import { Button } from "@/components/ui/button";
import type { Answer } from "../../student/answering/drafts";
import { StudentExamNavigator } from "../../student/components/navigator";
import { StudentExamQuestionView } from "../../student/components/question";
import type { StudentExamQuestion } from "../../student/types";
import type { ExamFormValues } from "../../validation";

/** Student-facing questions only: prompts and choice labels, never keys, model answers or marks. */
export function previewQuestions(parts: ExamFormValues["parts"]) {
  let number = 0;
  const instructions: Record<string, { title: string; instructions: string }> = {};
  const questions = parts.flatMap((part, p) => {
    const partId = `part-${p}`;
    instructions[partId] = { title: part.title, instructions: part.instructions };
    return part.questions.map((question, q): StudentExamQuestion => ({
      id: `question-${p}-${q}`, number: ++number, prompt: question.prompt, excluded: false, kind: part.kind, partId,
      choices: part.kind === "question_sheet" ? question.choices.map((choice, c) => ({ id: `choice-${p}-${q}-${c}`, label: choice.label })) : [],
    }));
  });
  return { questions, instructions };
}

const blank: Answer = { choiceId: null, text: null };

/** The exam as a student answers it, one question at a time; answers stay in this preview. */
export function ExamStudentPreview({ values }: { values: ExamFormValues }) {
  return <StudentPreview><ExamPreviewPage values={values} /></StudentPreview>;
}

function ExamPreviewPage({ values }: { values: ExamFormValues }) {
  const { questions, instructions } = previewQuestions(values.parts ?? []);
  const [currentId, setCurrentId] = useState(questions[0]?.id ?? null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const index = questions.findIndex((question) => question.id === currentId);
  const question = questions[index];
  const answered = (id: string) => Boolean(answers[id]?.choiceId || answers[id]?.text?.trim());
  const done = questions.filter((item) => answered(item.id)).length;
  return (
    <div className="flex min-h-full flex-col md:h-full">
      <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{values.title?.trim() || "Untitled exam"}</span>
        {values.timeLimit?.trim() && <span className="flex items-center gap-1.5 text-base tabular-nums"><IconClock className="size-5" />{values.timeLimit.trim()}:00</span>}
      </header>
      <div className="grid min-h-0 flex-1 md:grid-rows-[minmax(0,1fr)] md:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className="hidden min-h-0 overflow-y-auto border-e p-4 md:block">
          <StudentExamNavigator questions={questions} currentId={currentId} answered={answered} conflicts={new Set()} flagged={new Set()} onSelect={setCurrentId} />
        </aside>
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 py-8 md:overflow-y-auto md:px-10">
          {question ? (
            <StudentExamQuestionView key={question.id} question={question} part={instructions[question.partId]} value={answers[question.id] ?? blank}
              conflict={undefined} editable progress={`${done} of ${questions.length} answered`}
              onChange={(value) => setAnswers((previous) => ({ ...previous, [question.id]: value }))} onResolve={() => undefined} />
          ) : <p role="status">No questions yet.</p>}
          <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="outline" disabled={index <= 0} onClick={() => setCurrentId(questions[index - 1].id)}><IconChevronLeft />Previous</Button>
            <Button type="button" variant="outline" disabled={index < 0 || index >= questions.length - 1} onClick={() => setCurrentId(questions[index + 1].id)}>Next<IconChevronRight /></Button>
          </div>
        </div>
      </div>
    </div>
  );
}
