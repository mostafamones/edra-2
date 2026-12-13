import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, Image01Icon } from "@hugeicons/core-free-icons";
import { RichText } from "@/components/shared/assessment/images/text";
import { imageIds, plainText } from "@/components/shared/assessment/images/tokens";
import { cardVariant } from "@/components/shared/card-variant";
import { IconCircleCheck } from "@/components/shared/icons";
import { MathText } from "@/components/shared/math-text";
import { QuestionScoring } from "@/components/shared/assessment/scoring";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { rise } from "@/lib/rise";
import { formatScore, sumScores } from "@/lib/score";
import { cn } from "@/lib/utils";
import type { AssessmentDetails } from "../details";

type Props = { details: AssessmentDetails; partId?: string; onPart: (id: string) => void };
const EXPAND_EASE = [0.22, 1, 0.36, 1] as const;

export function AssessmentQuestions({ details, partId, onPart }: Props) {
  const { parts } = details.value;
  const part = parts.find(item => item.id === partId) ?? parts[0];
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const reduceMotion = useReducedMotion();

  if (!part) return <Empty><EmptyHeader><EmptyTitle>No parts yet</EmptyTitle></EmptyHeader></Empty>;

  const activeMarks = sumScores(part.questions.filter(q => !q.excluded).map(q => q.maxScore)) ?? "0";
  const count = part.questions.length;

  function toggle(id: string) {
    setOpenIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="rise-in flex flex-wrap items-center justify-between gap-3 px-6 pt-4 pb-3" style={rise(0)}>
        {parts.length > 1 ? (
          <Select value={part.id} onValueChange={onPart}>
            <SelectTrigger aria-label="Part" className="h-8 w-auto min-w-44 max-w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {parts.map(item => <SelectItem key={item.id} value={item.id}>{item.title || `Part ${item.position}`}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : (
          <span dir="auto" className="truncate text-sm font-medium">{part.title || `Part ${part.position}`}</span>
        )}
        <span className="text-xs text-muted-foreground tabular-nums">
          {count} {count === 1 ? "question" : "questions"} · {formatScore(activeMarks)} marks
        </span>
      </div>

      <div key={part.id} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pb-5">
        {part.questions.length === 0 ? (
          <Empty className="rise-in border py-10" style={rise(1)}><EmptyHeader><EmptyTitle>No questions in this part</EmptyTitle></EmptyHeader></Empty>
        ) : (
          <Card className={cn(cardVariant("border"), "rise-in gap-0 overflow-hidden py-0")} style={rise(1)}>
            <ol aria-label="Questions" className="divide-y divide-border/50">
              {part.questions.map(question => {
                const number = "number" in question ? question.number : question.position;
                const expanded = openIds.has(question.id);
                const preview = question.prompt ? plainText(question.prompt).trim() : "";
                const hasImages = Boolean(
                  (question.prompt && imageIds(question.prompt).length > 0)
                  || question.choices.some(choice => imageIds(choice.label).length > 0),
                );
                const correctChoice = question.choices.find(choice => choice.isCorrect);

                return (
                  <li key={question.id} className={cn("group transition-colors", expanded && "bg-muted/20")}>
                    <div className="flex items-start gap-2 px-4 py-3 transition-colors hover:bg-muted/40">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => toggle(question.id)}
                        className="flex min-w-0 flex-1 items-start gap-3 rounded-md text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                        <span className={cn(
                          "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-medium text-muted-foreground tabular-nums",
                          question.excluded && "line-through opacity-60",
                        )}>
                          {number}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div dir="auto" className={cn(
                            "line-clamp-2 text-sm leading-snug wrap-anywhere",
                            preview ? "text-foreground" : "italic text-muted-foreground",
                            question.excluded && "text-muted-foreground line-through",
                          )}>
                            {preview ? <MathText value={preview} /> : "Untitled question"}
                          </div>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                        <QuestionScoring key={question.id} id={question.id} compact />
                        {hasImages && (
                          <HugeiconsIcon icon={Image01Icon} strokeWidth={1.5} className="size-3.5 text-muted-foreground" aria-hidden="true" />
                        )}
                        {correctChoice && !question.excluded && (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-600 tabular-nums dark:text-emerald-400">
                            {String.fromCharCode(64 + correctChoice.position)}
                          </span>
                        )}
                        {question.excluded ? (
                          <Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-normal">Excluded</Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground tabular-nums">{formatScore(question.maxScore)}m</span>
                        )}
                        <button
                          type="button"
                          aria-label={expanded ? `Collapse question ${number}` : `Expand question ${number}`}
                          onClick={() => toggle(question.id)}
                          className="flex size-6 items-center justify-center rounded text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
                          <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={1.5}
                            className={cn("size-4 transition-transform duration-200", expanded && "rotate-180")}
                            aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <AnimatePresence initial={false}>
                      {expanded && (
                        <motion.div
                          key="details"
                          initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                          transition={{ duration: reduceMotion ? 0 : 0.2, ease: EXPAND_EASE }}
                          className="overflow-hidden">
                          <div className="space-y-3 border-t border-border/40 bg-muted/15 px-4 py-3.5 pl-13">
                            <div dir="auto" className="overflow-x-auto text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere">
                              <RichText value={question.prompt || "Untitled question"} images="full" />
                            </div>

                            {question.choices.length > 0 && (
                              <ol className="space-y-1.5">
                                {question.choices.map(choice => (
                                  <li key={choice.id} className={cn(
                                    "flex items-start gap-2.5 rounded-lg border px-3 py-2 text-sm",
                                    choice.isCorrect ? "border-emerald-500/40 bg-emerald-500/[0.06]" : "border-border/60 bg-background/50",
                                  )}>
                                    <span className={cn(
                                      "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded text-[11px] font-semibold",
                                      choice.isCorrect ? "bg-emerald-600 text-white" : "bg-muted text-muted-foreground",
                                    )}>
                                      {String.fromCharCode(64 + choice.position)}
                                    </span>
                                    <div className="min-w-0 flex-1 overflow-x-auto wrap-anywhere" dir="auto">
                                      <RichText value={choice.label} images="thumbnails" />
                                    </div>
                                    {choice.isCorrect && (
                                      <span className="mt-0.5 shrink-0">
                                        <IconCircleCheck className="size-4 text-emerald-600" aria-hidden="true" />
                                        <span className="sr-only">Correct answer</span>
                                      </span>
                                    )}
                                  </li>
                                ))}
                              </ol>
                            )}

                            {question.modelAnswer && (
                              <div className="space-y-1 rounded-lg border border-border/60 bg-background/50 px-3 py-2.5">
                                <h3 className="text-xs font-medium text-muted-foreground">Model answer</h3>
                                <div dir="auto" className="overflow-x-auto text-sm whitespace-pre-wrap wrap-anywhere">
                                  <RichText value={question.modelAnswer} images="thumbnails" />
                                </div>
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </li>
                );
              })}
            </ol>
          </Card>
        )}
      </div>
    </div>
  );
}
