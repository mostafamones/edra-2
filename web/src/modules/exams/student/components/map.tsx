import { IconInfoCircle, IconLoader2, IconSend } from "@/components/shared/icons";

import { cardVariant } from "@/components/shared/card-variant";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import type { AnsweringSnapshot } from "../answering/controller";
import type { StudentExamQuestion } from "../types";
import { StudentExamNavigator } from "./navigator";
import { StudentExamSaveStatus } from "./save-status";
import { StudentExamTimer } from "./timer";

type Props = {
  state: AnsweringSnapshot;
  questions: StudentExamQuestion[];
  unanswered: number;
  flagged: ReadonlySet<string>;
  conflicts: ReadonlySet<string>;
  answered: (questionId: string) => boolean;
  remaining: () => number | null;
  disabled: boolean;
  submitting: boolean;
  onSelect: (questionId: string) => void;
  onSubmit: () => void;
  /** Renders above Submit, such as the development warnings toggle. */
  action?: React.ReactNode;
  className?: string;
};

/**
 * The exam's in-page question map, matching the assignment editor: title, time left and instructions,
 * then progress and the numbered map grouped by part, then the save state and Submit.
 */
export function StudentExamMap({ state, questions, unanswered, flagged, conflicts, answered, remaining, disabled, submitting, onSelect, onSubmit, action, className }: Props) {
  const done = questions.length - unanswered;
  const flaggedCount = questions.filter((question) => flagged.has(question.id)).length;
  return (
    <Card className={cn(cardVariant("border"), "h-full gap-0 py-0", className)}>
      <div className="flex flex-col gap-3 border-b p-4">
        <h1 className="text-base font-semibold tracking-tight break-words">{state.title}</h1>
        <div className="flex items-center justify-between gap-2">
          <StudentExamTimer remaining={remaining} className="text-base [&_svg]:size-5" />
          {state.instructions && (
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" aria-label="Instructions"><IconInfoCircle aria-hidden="true" />Instructions</Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="max-h-[60svh] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto text-sm break-words whitespace-pre-wrap">{state.instructions}</PopoverContent>
            </Popover>
          )}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
          <span><span className="font-medium">Answered</span> <span className="text-muted-foreground tabular-nums">{done} / {questions.length}</span></span>
          {flaggedCount > 0 && <span><span className="font-medium">Flagged</span> <span className="text-muted-foreground tabular-nums">{flaggedCount}</span></span>}
        </p>
        <StudentExamNavigator disabled={disabled} questions={questions} parts={state.partInstructions} currentId={state.currentId} answered={answered}
          conflicts={conflicts} flagged={flagged} onSelect={onSelect} />
      </div>
      <div className="flex flex-col gap-3 border-t p-4">
        <StudentExamSaveStatus state={state} />
        {action}
        <Button className="w-full" disabled={disabled} onClick={onSubmit}>
          {submitting ? <IconLoader2 className="animate-spin" aria-hidden="true" /> : <IconSend aria-hidden="true" />}Submit exam
        </Button>
      </div>
    </Card>
  );
}
