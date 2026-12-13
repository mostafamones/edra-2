import { QuestionScoring, useScoringQuestion } from "../scoring";

import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useFormContext, useWatch, type FieldValues } from "react-hook-form";

import { cardVariant } from "@/components/shared/card-variant";
import { Card } from "@/components/ui/card";
import { IconChevronDown, IconLock } from "@/components/shared/icons";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NumberInput } from "@/components/shared/app-input";
import { Segmented } from "@/components/shared/segmented";
import { Field, FieldLabel } from "@/components/ui/field";
import { formatScore } from "@/lib/score";
import { detachDraft, identifyDraft } from "../authoring";
import { OutlineContext } from "../outline";
import { PartFrame } from "../part-frame";
import { kindOf, type EditorChoice, type EditorPart, type EditorQuestion, type PartsConfig } from "./config";
import { convertQuestion } from "./convert";
import { QuestionsEditor } from "./questions";

/**
 * What the editor set aside while the form is open, per question: the choices a type without them dropped,
 * and the questions removed from the end. Both come back when the type or the count is changed back.
 */
export type PartStash = { choices: Map<string, EditorChoice[]>; removed: Map<string, EditorQuestion[]> };

export const newStash = (): PartStash => ({ choices: new Map(), removed: new Map() });

type Props = {
  config: PartsConfig;
  maxParts: number;
  locked: boolean;
  index: number;
  stash: PartStash;
  /** Extra tools in the advanced options, such as an import. */
  tools?: (api: { kind: string; setQuestions: (questions: EditorQuestion[]) => void }) => ReactNode;
  questionPicker?: (api: { kind: string; partTitle: string; iconOnly?: boolean; full: boolean; remaining: number; append: (questions: EditorQuestion[]) => boolean }) => ReactNode;
};

/** A question without stored ids: an autosave may already have deleted the original. */
const withoutIds = (question: EditorQuestion): EditorQuestion => detachDraft(question);

/** The active part owns structural edits and the undo history for its question list. */
export function PartEditor({ config, maxParts, locked, index, stash, tools, questionPicker }: Props) {
  const { control, setValue, getValues } = useFormContext<FieldValues>();
  const parts = (useWatch({ control, name: "parts" }) ?? []) as EditorPart[];
  const part = parts[index];
  const history = useRef<{ questions: EditorQuestion[]; selected: number }[]>([]);
  const [countText, setCountText] = useState<string | null>(null);
  const outline = useContext(OutlineContext);
  const linkedEntry = useRef<HTMLLIElement>(null);
  useEffect(() => {
    linkedEntry.current?.scrollIntoView({ block: "center" });
  }, [outline?.targetId]);
  const key = part?._draftId ?? part?.id ?? String(index);
  const questionsPath = `parts.${index}.questions`;

  /** Remembers the questions before a removal, so Cmd/Ctrl+Z can bring them back. */
  function snapshot() {
    history.current.push({ questions: (getValues(questionsPath) as EditorQuestion[]).map(withoutIds), selected: outline?.question ?? 0 });
    if (history.current.length > 20) history.current.shift();
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (locked || document.querySelector('[role="dialog"]')) return;
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.key.toLowerCase() !== "z") return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable=true]")) return;
      const previous = history.current.pop();
      if (!previous) return;
      event.preventDefault();
      stash.removed.delete(key);
      setValue(questionsPath, identifyDraft(previous.questions), { shouldDirty: true });
      outline?.select(index, previous.selected);
      toast("Change undone");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (!part) return null;
  const kind = kindOf(config, part.responseMode ? "essay" : part.kind);
  const count = part.questions.length;


  /**
   * Changing the type keeps the entered marks; choices follow the new type's shape. A type without
   * choices sets the previous ones aside, and they come back when the type is switched back.
   */
  function choicesFor(question: EditorQuestion, target: typeof kind) {
    const id = question._draftId ?? question.id;
    if (!target.choices) {
      if (id && question.choices.length) stash.choices.set(id, detachDraft(question.choices));
      return [];
    }
    if (question.choices.length) return question.choices;
    return (id && stash.choices.get(id)) || config.blankChoices(target);
  }

  function changeKind(next: string) {
    const target = kindOf(config, next);
    history.current.length = 0;
    const questions = getValues(questionsPath) as EditorQuestion[];
    if (config.kinds.some((option) => option.value === "essay")) {
      setValue(`parts.${index}.responseMode`, next === "essay" ? "upload" : undefined, { shouldDirty: true });
    }
    setValue(`parts.${index}.kind`, next === "essay" ? "file_upload" : next, { shouldDirty: true });
    setValue(questionsPath, identifyDraft(questions.map((question) => ({
      ...question,
      choices: choicesFor(question, target),
    }))), { shouldDirty: true });
  }

  /**
   * Sets the number of questions. Removing always takes them from the end and keeps them aside; adding
   * brings those back first, with their content, then adds blank ones carrying the last mark.
   */
  function resize(target: number) {
    const next = Math.max(0, Math.min(config.maxQuestions, Math.floor(target)));
    const questions = getValues(questionsPath) as EditorQuestion[];
    if (next === questions.length) return;
    const removed = stash.removed.get(key) ?? [];
    if (next < questions.length) {
      snapshot();
      stash.removed.set(key, [...questions.slice(next).map(withoutIds), ...removed]);
      setValue(questionsPath, questions.slice(0, next), { shouldDirty: true });
      return;
    }
    const needed = next - questions.length;
    const restored = removed.slice(0, needed).map((question) => ({
      ...question, choices: !kind.choices ? [] : question.choices.length > 0 ? question.choices : config.blankChoices(kind),
    }));
    stash.removed.set(key, removed.slice(needed));
    const marks = (restored.at(-1) ?? questions.at(-1))?.maxScore || "1";
    const blanks = Array.from({ length: needed - restored.length }, () => config.blankQuestion(kind, marks));
    setValue(questionsPath, [...questions, ...identifyDraft([...restored, ...blanks])], { shouldDirty: true });
  }

  const questionKinds = config.kinds.filter((option) => option.layout === "pager");
  const choiceKind = questionKinds.find((option) => option.choices);
  const partKinds = config.kinds.filter((option) => option.layout !== "pager" || option.choices);

  function changeQuestionType(next: string) {
    if (locked || next === kind.value || !outline) return;
    const current = Math.min(outline.question, count - 1);
    const question = part.questions[current];
    if (!question) return;
    const choices = choicesFor(question, kindOf(config, next));
    const result = convertQuestion(parts, index, current, next, choices, maxParts, config.maxQuestions);
    if (!result) {
      toast.error("Part limit reached. Make room for a different question type first.");
      return;
    }
    history.current.length = 0;
    setValue("parts", identifyDraft(result.parts), { shouldDirty: true });
    outline.select(result.position, result.selected);
    if (result.position !== index) toast("Question moved to " + result.parts[result.position].title);
  }

  const pickerApi = !locked ? {
    kind: part.kind,
    partTitle: part.title?.trim() || `Part ${index + 1}`,
    full: count >= config.maxQuestions,
    remaining: Math.max(0, config.maxQuestions - count),
    append: (added: EditorQuestion[]) => {
      const current = getValues(`parts.${index}`) as EditorPart | undefined;
      if (!current || current.id !== part.id || current.kind !== part.kind || added.length === 0 || current.questions.length + added.length > config.maxQuestions) return false;
      const firstNew = current.questions.length;
      setCountText(null);
      setValue(questionsPath, [...current.questions, ...identifyDraft(added)], { shouldDirty: true });
      outline?.select(index, firstNew);
      return true;
    },
  } : null;
  const pickerNode = pickerApi ? questionPicker?.(pickerApi) : null;
  const iconPickerNode = pickerApi ? questionPicker?.({ ...pickerApi, iconOnly: true }) : null;

  return (
    <PartFrame index={index} locked={locked} pager={kind.layout === "pager"}
      type={(
        <Field className="w-auto">
          <FieldLabel>Type</FieldLabel>
          {partKinds.length === 1 ? <span className="flex h-9 items-center text-sm">Questions</span> : (
            <Segmented label="Part type" value={kind.layout === "pager" ? choiceKind?.value ?? kind.value : kind.value}
              disabled={locked} onChange={changeKind} className="h-9 max-sm:[&_button]:px-2 max-sm:[&_button]:text-xs"
              options={partKinds.map((value) => ({ value: value.value, label: value.layout === "pager" ? "Questions" : value.value === "file_upload" ? "Files" : value.label }))} />
          )}
        </Field>
      )}
      advanced={(
        <div className="flex flex-wrap items-end gap-3">
          {!locked && (
            <Field className="w-56">
              <FieldLabel htmlFor="part-count">Number of {kind.lesson === "question" ? "questions" : "entries"}</FieldLabel>
              <NumberInput id="part-count" variant="md" min={0} max={config.maxQuestions} step={1} className="text-center tabular-nums"
                value={countText ?? String(count)}
                onChange={(event) => {
                  const text = event.target.value;
                  setCountText(text);
                  if (/^\d+$/.test(text)) resize(Number(text));
                }}
                onBlur={() => setCountText(null)} />
            </Field>
          )}
          {!locked && tools?.({ kind: part.kind, setQuestions: (questions) => { setCountText(null); setValue(questionsPath, questions, { shouldDirty: true }); } })}
        </div>
      )}>
      {locked && kind.layout !== "pager" ? (
        <Card className={`${cardVariant("border")} gap-0 py-0`}>
          <div className="flex items-center gap-2 border-b px-4 py-3 text-sm font-medium">
            {kind.label}
            <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground"><IconLock className="size-3.5" />Locked</span>
          </div>
          <ol className="divide-y">
            {part.questions.map((question, position) => {
              const linked = Boolean(question.id && question.id === outline?.targetId);
              return (
                <li key={question.id ?? question._draftId ?? position} ref={linked ? linkedEntry : null} aria-current={linked || undefined}
                  className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm tabular-nums aria-current:bg-muted/50">
                  <span>Entry {position + 1}</span>
                  {kind.choices && <EntryAnswer id={question.id} fallback={question.choices.findIndex(choice => choice.isCorrect)} />}
                  <span className="ml-auto font-medium">{formatScore(question.maxScore)} {Number(question.maxScore) === 1 ? "mark" : "marks"}</span>
                  <QuestionScoring id={question.id} />
                </li>
              );
            })}
          </ol>
          {!count && <p className="p-4 text-sm text-muted-foreground">No entries</p>}
        </Card>
      ) : (
        <QuestionsEditor config={config} partIndex={index} kind={kind} readOnly={locked} onResize={resize} onSnapshot={snapshot}
          picker={pickerNode} iconPicker={iconPickerNode}
          questionType={(
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" disabled={locked} variant="ghost" size="sm" className="-ml-2 self-start" aria-label="Question type">
                  {kind.choices ? "Multiple choice" : "Essay"}{!locked && <IconChevronDown />}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuRadioGroup value={kind.value} onValueChange={changeQuestionType}>
                  {questionKinds.map((option) => (
                    <DropdownMenuRadioItem key={option.value} value={option.value}>
                      {option.choices ? "Multiple choice" : "Essay"}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )} />
      )}
    </PartFrame>
  );
}

function EntryAnswer({ id, fallback }: { id?: string; fallback: number }) {
  const correct = useScoringQuestion(id)?.choices.findIndex(choice => choice.isCorrect) ?? fallback;
  return <span className="text-muted-foreground">Correct answer {correct < 0 ? "—" : String.fromCharCode(65 + correct)}</span>;
}
