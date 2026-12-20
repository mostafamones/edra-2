import { IconAlertTriangle, IconFlagFilled } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { StudentExamQuestion } from "../types";

type Props = {
  /** Answerable questions only; excluded ones are skipped and nothing is renumbered. */
  questions: StudentExamQuestion[];
  /** Part titles by id; when given, the map is grouped under each part as in the assignment editor. */
  parts?: Record<string, { title: string }>;
  currentId: string | null;
  disabled?: boolean;
  answered: (questionId: string) => boolean;
  conflicts: ReadonlySet<string>;
  flagged: ReadonlySet<string>;
  onSelect: (questionId: string) => void;
  className?: string;
};

/** Numbered question navigator: current, answered, unanswered and flagged at a glance; any question can be revisited. */
export function StudentExamNavigator({ questions, parts, currentId, answered, conflicts, flagged, onSelect, disabled, className }: Props) {
  const groups = questions.reduce<{ partId: string; questions: StudentExamQuestion[] }[]>((list, question) => {
    const last = list.at(-1);
    if (last && last.partId === question.partId) last.questions.push(question);
    else list.push({ partId: question.partId, questions: [question] });
    return list;
  }, []);
  return (
    <nav aria-label="Questions" className={cn("flex flex-col gap-4", className)}>
      {groups.map((group, groupIndex) => (
        <div key={`${group.partId}:${groupIndex}`} className="flex flex-col gap-2">
          {parts && <h3 className="truncate text-xs font-medium text-muted-foreground">{parts[group.partId]?.title || `Part ${groupIndex + 1}`}</h3>}
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-1.5">
            {group.questions.map((question) => {
              const current = question.id === currentId;
              const done = answered(question.id);
              const flag = flagged.has(question.id);
              const conflict = conflicts.has(question.id);
              const state = conflict ? "changed elsewhere" : done ? "answered" : "unanswered";
              return (
                <li key={question.id}>
                  <Button disabled={disabled} type="button" variant={current ? "default" : done ? "secondary" : "outline"}
                    aria-current={current ? "step" : undefined} aria-label={`Question ${question.number}, ${state}${flag ? ", flagged" : ""}`}
                    className={cn("relative aspect-square h-auto w-full tabular-nums", !done && !current && "border-dashed", conflict && "ring-2 ring-amber-500")}
                    onClick={() => onSelect(question.id)}>
                    {question.number}
                    {conflict && <IconAlertTriangle className="absolute -top-1 -left-1 size-3.5! rounded-full bg-background text-amber-600 dark:text-amber-400" aria-hidden="true" />}
                    {flag && <IconFlagFilled className="absolute -top-1 -right-1 size-3.5! text-amber-500" aria-hidden="true" />}
                  </Button>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </nav>
  );
}
