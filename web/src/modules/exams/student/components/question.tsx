import { useRef, useState } from "react";
import { IconAlertTriangle, IconFileUpload, IconPencil, IconX } from "@/components/shared/icons";

import { InstructionsTip } from "@/components/shared/instructions-tip";
import { RichText } from "@/components/shared/assessment/images/text";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import type { Answer } from "../answering/drafts";
import type { StudentExamQuestion } from "../types";

type Props = {
  question: StudentExamQuestion;
  part: { title: string; instructions: string } | undefined;
  value: Answer;
  /** The newer acknowledged value when this device's pending answer conflicts with it. */
  conflict: Answer | undefined;
  editable: boolean;
  onChange: (value: Answer) => void;
  onResolve: (choice: "mine" | "saved") => void;
  /** Answerable completion, shown apart from the original question number. */
  progress?: string;
  /** The current question's Flag control, beside its heading. */
  flag?: React.ReactNode;
  uploads?: (write: React.ReactNode) => React.ReactNode;
};

const letter = (index: number) => String.fromCharCode(65 + index);

/** One question: authored text and images, then choices (Question Sheet) or part files and a text answer (Written Work). */
export function StudentExamQuestionView({ question, part, value, conflict, editable, onChange, onResolve, progress, flag, uploads }: Props) {
  const [writing, setWriting] = useState(value.text !== null);
  const focusText = useRef(false);
  const write = writing || value.text !== null || conflict ? null : (
    <Button type="button" variant="outline" disabled={!editable} onClick={() => { focusText.current = true; setWriting(true); }}>
      <IconPencil aria-hidden="true" />Write answer
    </Button>
  );
  const heading = `question-${question.id}`;
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
          {/* The authored number: excluded questions are skipped, never renumbered. Focused when picked from the map. */}
          <h2 id={heading} tabIndex={-1} className="font-medium outline-none">Question {question.number}</h2>
          {progress && <span className="tabular-nums">{progress}</span>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <InstructionsTip sections={[{ text: part?.instructions ?? "" }]} label={part?.title ? `${part.title} instructions` : "Part instructions"} />
          {flag}
        </div>
      </div>
      {question.prompt && <div className="whitespace-pre-wrap text-lg leading-8 font-medium break-words"><RichText value={question.prompt} images="full" /></div>}
      {conflict && <Conflict question={question} saved={conflict} disabled={!editable} onResolve={onResolve} />}
      {question.kind === "question_sheet" ? (
        <div className="flex flex-col gap-2">
          <div role="radiogroup" aria-labelledby={heading} className="flex flex-col gap-2" onKeyDown={(event) => {
            // As in the answer-sheet editor: typing a choice letter picks it.
            if (!editable || event.metaKey || event.ctrlKey || event.altKey || event.key.length !== 1) return;
            const chosen = question.choices[event.key.toUpperCase().charCodeAt(0) - 65];
            if (!chosen) return;
            event.preventDefault();
            onChange({ choiceId: chosen.id, text: null });
            document.getElementById(`choice-key-${chosen.id}`)?.focus();
          }}>
            {question.choices.map((choice, index) => {
              const selected = value.choiceId === choice.id;
              const pick = () => { if (editable) onChange({ choiceId: choice.id, text: null }); };
              return (
                // As in the assignment editor: the letter is the keyboard control; the whole card is a larger pointer target.
                <div key={choice.id} onClick={(event) => { if (!(event.target as HTMLElement).closest("[data-image-id], button")) pick(); }}
                  className={cn("flex items-center gap-3 rounded-lg border p-2 transition-colors", editable && "cursor-pointer hover:bg-muted/50",
                    selected && "border-primary/60 bg-primary/5 hover:bg-primary/5")}>
                  <Button type="button" role="radio" aria-checked={selected} id={`choice-key-${choice.id}`}
                    aria-labelledby={`choice-key-${choice.id} choice-text-${choice.id}`} disabled={!editable}
                    variant={selected ? "default" : "outline"} className={cn("size-8 shrink-0 font-semibold disabled:opacity-100", !selected && "bg-transparent")} onClick={pick}>
                    {letter(index)}
                  </Button>
                  <span id={`choice-text-${choice.id}`} className="min-w-0 flex-1 whitespace-pre-wrap"><RichText value={choice.label} images="full" /></span>
                </div>
              );
            })}
          </div>
          {value.choiceId && editable && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ choiceId: null, text: null })}
              className="self-end text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20">
              <IconX aria-hidden="true" />Clear answer
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {!write && <Textarea ref={(node) => {
            if (node && focusText.current) { focusText.current = false; node.focus(); }
          }} value={value.text ?? ""} disabled={!editable} maxLength={10_000} rows={8} aria-labelledby={heading}
            onChange={(event) => onChange({ choiceId: null, text: event.target.value })} />}
          {uploads ? uploads(write) : (
            <div className="flex flex-wrap gap-3">
              <Button type="button" variant="outline" disabled><IconFileUpload aria-hidden="true" />Add files</Button>
              {write}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Conflict({ question, saved, disabled, onResolve }: {
  question: StudentExamQuestion; saved: Answer; disabled: boolean; onResolve: (choice: "mine" | "saved") => void;
}) {
  const index = question.choices.findIndex((choice) => choice.id === saved.choiceId);
  const savedText = question.kind === "written_work" ? saved.text : index >= 0 ? `Choice ${letter(index)}` : null;
  return (
    <Alert>
      <IconAlertTriangle aria-hidden="true" />
      <AlertTitle>This answer was changed in another tab or device</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <span className="line-clamp-4 whitespace-pre-wrap">Saved answer: {savedText ?? "No answer"}</span>
        <span className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onResolve("mine")}>Keep my answer</Button>
          <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onResolve("saved")}>Use saved answer</Button>
        </span>
      </AlertDescription>
    </Alert>
  );
}
