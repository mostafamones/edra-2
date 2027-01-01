import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CorrectionQuestion } from "./correction";

export type ScoringProps = { children: ReactNode; openEditor?: (id: string) => void };
type Props = ScoringProps & {
  questions: CorrectionQuestion[];
  canCorrect: boolean;
  history: { questionId: string; revision: number; label: string }[];
  dialog: (question: CorrectionQuestion, mode: "key" | "exclude", close: () => void) => ReactNode;
};

const Scoring = createContext<(Omit<Props, "children" | "questions"> & { byId: Map<string, CorrectionQuestion> }) | null>(null);

export function ScoringProvider({ children, questions, canCorrect, history, dialog, openEditor }: Props) {
  const byId = useMemo(() => new Map(questions.map(q => [q.id, q])), [questions]);
  const value = useMemo(() => ({ canCorrect, history, dialog, openEditor, byId }), [canCorrect, history, dialog, openEditor, byId]);
  return <Scoring.Provider value={value}>{children}</Scoring.Provider>;
}

export function useScoringQuestion(id?: string) {
  const scoring = useContext(Scoring);
  return id ? scoring?.byId.get(id) : undefined;
}

export function QuestionScoring({ id, compact = false }: { id?: string; compact?: boolean }) {
  const scoring = useContext(Scoring);
  const question = useScoringQuestion(id);
  const [mode, setMode] = useState<"key" | "exclude" | null>(null);
  if (!scoring || !question) return null;
  const { canCorrect, openEditor, dialog } = scoring;
  const history = scoring.history.filter(item => item.questionId === id);
  if (!question.excluded && !canCorrect && !history.length) return null;

  if (compact) {
    if (question.excluded) return null;
    if (!canCorrect) return null;
    return (
      <div className={cn(
        "flex items-center gap-0.5 transition-opacity",
        mode ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
      )}>
        {question.choices.length > 0 && (
          <Button type="button" variant="ghost" size="xs" className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => openEditor ? openEditor(question.id) : setMode("key")}>
            Correct key
          </Button>
        )}
        <Button type="button" variant="ghost" size="xs" className="h-6 px-2 text-xs text-muted-foreground hover:text-destructive"
          onClick={() => setMode("exclude")}>
          Exclude
        </Button>
        {mode && dialog(question, mode, () => setMode(null))}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {history.map(item => <span className="mr-auto text-xs text-muted-foreground" key={item.revision}>Revision {item.revision} · {item.label}</span>)}
      {question.excluded ? <Badge variant="secondary">Excluded</Badge> : canCorrect && <>
        {question.choices.length > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={() => openEditor ? openEditor(question.id) : setMode("key")}>Correct key</Button>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={() => setMode("exclude")}>Exclude</Button>
      </>}
      {mode && dialog(question, mode, () => setMode(null))}
    </div>
  );
}
