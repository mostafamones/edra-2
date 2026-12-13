import { RichText } from "@/components/shared/assessment/images/text";
import { cardVariant } from "@/components/shared/card-variant";
import { IconCircleCheck } from "@/components/shared/icons";
import { QuestionScoring } from "@/components/shared/assessment/scoring";
import { Card } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatScore } from "@/lib/score";
import type { AssessmentDetails } from "../details";

type Props = { details: AssessmentDetails; partId?: string; onPart: (id: string) => void };

export function AssessmentQuestions({ details, partId, onPart }: Props) {
  const { parts } = details.value;
  const part = parts.find(item => item.id === partId) ?? parts[0];
  if (!part) return <Empty><EmptyHeader><EmptyTitle>No parts yet</EmptyTitle></EmptyHeader></Empty>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-6 pt-4 pb-3">
        <Select value={part.id} onValueChange={onPart}>
          <SelectTrigger aria-label="Part" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            {parts.map(item => <SelectItem key={item.id} value={item.id}>{item.title || `Part ${item.position}`}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div key={part.id} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pb-5">
        {part.instructions && <div dir="auto" className="whitespace-pre-wrap text-muted-foreground wrap-anywhere"><RichText value={part.instructions} /></div>}
        {part.questions.length === 0 && <Empty><EmptyHeader><EmptyTitle>No questions in this part</EmptyTitle></EmptyHeader></Empty>}
        {part.questions.map(question => (
          <Card key={question.id} className={`${cardVariant("border")} gap-3 p-4`}>
            <div className="flex items-center justify-between gap-2 text-xs font-medium tabular-nums">
              <span>Q{"number" in question ? question.number : question.position}</span>
              {!question.excluded && <span>{formatScore(question.maxScore)} marks</span>}
            </div>
            <div dir="auto" className="overflow-x-auto whitespace-pre-wrap wrap-anywhere"><RichText value={question.prompt || "Untitled question"} images="full" /></div>
            {question.choices.length > 0 && (
              <ol className="divide-y">
                {question.choices.map(choice => (
                  <li key={choice.id} className="flex items-start gap-3 py-2 last:pb-0">
                    <span className="text-muted-foreground">{String.fromCharCode(64 + choice.position)}</span>
                    <div className="min-w-0 flex-1 overflow-x-auto wrap-anywhere" dir="auto"><RichText value={choice.label} images="thumbnails" /></div>
                    {choice.isCorrect && <span><IconCircleCheck className="size-4 text-emerald-600" aria-hidden="true" /><span className="sr-only">Correct answer</span></span>}
                  </li>
                ))}
              </ol>
            )}
            {question.modelAnswer && <div className="space-y-1 border-t pt-3">
              <h3 className="text-xs font-medium text-muted-foreground">Model answer</h3>
              <div dir="auto" className="overflow-x-auto whitespace-pre-wrap wrap-anywhere"><RichText value={question.modelAnswer} images="thumbnails" /></div>
            </div>}
            <QuestionScoring key={question.id} id={question.id} />
          </Card>
        ))}
      </div>
    </div>
  );
}
