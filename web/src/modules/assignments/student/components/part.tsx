import { IconAlertTriangle } from "@/components/shared/icons";

import { InstructionsTip } from "@/components/shared/instructions-tip";
import { RichText } from "@/components/shared/assessment/images/text";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { Answers, EditorPart } from "../types";

const letter = (position: number) => String.fromCharCode(64 + position);
const choiceLetter = (question: EditorPart["questions"][number], choiceId: string | null) => {
  const choice = question.choices.find((entry) => entry.id === choiceId);
  return choice ? letter(choice.position) : "blank";
};

/**
 * One Question Sheet or Answer Sheet part's questions (the editor passes one at a time), or a
 * Written Work part answered with text (all its questions together). Excluded questions are absent
 * and nothing is renumbered. Answer Sheet questions show their number and letters only.
 */
type Props = {
  part: EditorPart; answers: Answers;
  /** This device's differing choices, awaiting the student's decision. */
  conflicts: Answers;
  onChoose: (questionId: string, choiceId: string | null) => void;
  onResolve: (questionId: string, keep: "saved" | "mine") => void;
  /** The assignment's status, beside the question number. */
  badge?: React.ReactNode;
  /** The assignment's instructions, shown with the part's in a tooltip beside the question number. */
  instructions?: string | null;
  /** Off where the part title already carries the instructions tooltip. */
  showInstructions?: boolean;
};

export function StudentAssignmentPart({ part, answers, conflicts, onChoose, onResolve, badge, instructions, showInstructions = true }: Props) {
  const essay = part.kind === "file_upload";
  const sheet = part.kind === "answer_sheet";
  return (
    <section aria-label={part.title} className="flex flex-col gap-6">
      <ol className="flex flex-col gap-6">
        {part.questions.map((question) => {
          const heading = `question-${question.id}`;
          const value = answers[question.id] ?? null;
          return (
            <li key={question.id} className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <h3 id={heading} className="text-sm font-medium text-muted-foreground">Question {question.number}</h3>
                <div className="flex shrink-0 items-center gap-2">
                  {badge}
                  {showInstructions && <AssignmentInstructions part={part} instructions={instructions} />}
                </div>
              </div>
              {question.prompt && <div className="whitespace-pre-wrap text-lg leading-8 font-medium break-words"><RichText value={question.prompt} images="full" /></div>}
              {question.id in conflicts && (
                <Alert>
                  <IconAlertTriangle aria-hidden="true" />
                  {essay ? (
                    <>
                      <AlertTitle>Conflicting answers</AlertTitle>
                      <AlertDescription className="max-h-52 overflow-y-auto whitespace-pre-wrap wrap-anywhere">
                        <p><strong>Saved</strong> {value || "Blank"}</p>
                        <p><strong>This device</strong> {conflicts[question.id] || "Blank"}</p>
                      </AlertDescription>
                    </>
                  ) : <AlertTitle>Saved answer: {choiceLetter(question, value)} · This device: {choiceLetter(question, conflicts[question.id])}</AlertTitle>}
                  <AlertDescription className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => onResolve(question.id, "saved")}>Use saved answer</Button>
                    <Button type="button" size="sm" onClick={() => onResolve(question.id, "mine")}>Use this device’s answer</Button>
                  </AlertDescription>
                </Alert>
              )}
              {essay ? (
                <Textarea aria-label={`Answer to question ${question.number}`} className="min-h-44" maxLength={10000}
                  value={value ?? ""} onChange={(event) => onChoose(question.id, event.target.value || null)} />
              ) : <div role="radiogroup" aria-labelledby={heading} className={sheet ? "flex flex-wrap gap-2" : "flex flex-col gap-2"} onKeyDown={(event) => {
                // Typing a choice letter picks it, as in the exam.
                if (event.metaKey || event.ctrlKey || event.altKey || event.key.length !== 1) return;
                const chosen = question.choices.find((choice) => letter(choice.position) === event.key.toUpperCase());
                if (!chosen) return;
                event.preventDefault();
                onChoose(question.id, chosen.id);
                document.getElementById(`choice-${chosen.id}`)?.focus();
              }}>
                {question.choices.map((choice) => {
                  const selected = value === choice.id;
                  const tile = (
                    <Button type="button" role="radio" aria-checked={selected} id={`choice-${choice.id}`}
                      aria-labelledby={choice.label ? `choice-${choice.id} choice-text-${choice.id}` : undefined}
                      variant={selected ? "default" : "outline"} className={cn("size-8 shrink-0 font-semibold", !selected && "bg-transparent")}
                      onClick={() => onChoose(question.id, choice.id)}>
                      {letter(choice.position)}
                    </Button>
                  );
                  if (sheet || !choice.label) return <div key={choice.id}>{tile}</div>;
                  return (
                    // The letter is the keyboard control; the whole card is a larger pointer target for the same choice.
                    <div key={choice.id} onClick={(event) => { if (!(event.target as HTMLElement).closest("[data-image-id], button")) onChoose(question.id, choice.id); }}
                      className={cn("flex cursor-pointer items-center gap-3 rounded-lg border p-2 transition-colors hover:bg-muted/50", selected && "border-primary/60 bg-primary/5 hover:bg-primary/5")}>
                      {tile}
                      <span id={`choice-text-${choice.id}`} className="min-w-0 flex-1 whitespace-pre-wrap"><RichText value={choice.label} images="full" /></span>
                    </div>
                  );
                })}
              </div>}
              {!essay && value && <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => onChoose(question.id, null)}>Clear answer</Button>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The assignment's and the part's instructions behind one info button. */
export function AssignmentInstructions({ part, instructions }: { part: EditorPart; instructions?: string | null }) {
  return <InstructionsTip sections={[{ title: "Assignment", text: instructions ?? "" }, { title: part.title || "Part", text: part.instructions ?? "" }]} />;
}

/** Authored prompts above a files response; separately supplied work has none. */
export function UploadPrompts({ part }: { part: EditorPart }) {
  if (!part.questions.some((question) => question.prompt)) return null;
  return <ol className="grid gap-4">{part.questions.map((question) => (
    <li key={question.id} className="whitespace-pre-wrap wrap-anywhere">
      <h3 className="mb-2 text-sm text-muted-foreground">Question {question.number}</h3>
      <RichText value={question.prompt} images="full" />
    </li>
  ))}</ol>;
}
