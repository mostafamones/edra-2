import { createContext, useContext, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { CorrectionQuestion } from "./correction";

export type ScoringProps = { children: ReactNode; openEditor?: (id: string) => void };
type Props = ScoringProps & {
  questions: CorrectionQuestion[];
  canCorrect: boolean;
  history: { questionId: string; revision: number; label: string }[];
  dialog: (question: CorrectionQuestion, mode: "key" | "exclude", close: () => void) => ReactNode;
};

const Scoring = createContext<(Omit<Props, "children" | "questions"> & { byId: Map<string, CorrectionQuestion> }) | null>(null);

export function ScoringProvider({ children, questions, ...props }: Props) {
  const byId = new Map(questions.map(q => [q.id, q]));
  return <Scoring.Provider value={{ ...props, byId }}>{children}</Scoring.Provider>;
}

export function useScoringQuestion(id?: string) {
  const scoring = useContext(Scoring);
  return id ? scoring?.byId.get(id) : undefined;
}

export function QuestionScoring({ id }: { id?: string }) {
  const scoring = useContext(Scoring);
  const question = useScoringQuestion(id);
  const [mode, setMode] = useState<"key" | "exclude" | null>(null);
  if (!scoring || !question) return null;
  const { canCorrect, openEditor, dialog } = scoring;
  const history = scoring.history.filter(item => item.questionId === id);
  if (!question.excluded && !canCorrect && !history.length) return null;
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
