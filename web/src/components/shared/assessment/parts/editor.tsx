
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useFormContext, useWatch, type FieldValues } from "react-hook-form";

import { NumberInput } from "@/components/shared/app-input";
import { Segmented } from "@/components/shared/segmented";
import { Field, FieldLabel } from "@/components/ui/field";
import { formatScore } from "@/lib/score";
import { detachDraft, identifyDraft } from "../authoring";
import { OutlineContext } from "../outline";
import { PartFrame } from "../part-frame";
import { countLabel, kindOf, type EditorChoice, type EditorPart, type EditorQuestion, type PartsConfig } from "./config";
import { QuestionsEditor } from "./questions";

/**
 * What the editor set aside while the form is open, per part: the choices a type without them dropped,
 * and the questions removed from the end. Both come back when the type or the count is changed back.
 */
export type PartStash = { choices: Map<string, EditorChoice[][]>; removed: Map<string, EditorQuestion[]> };

export const newStash = (): PartStash => ({ choices: new Map(), removed: new Map() });

type Props = {
  config: PartsConfig;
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
export function PartEditor({ config, locked, index, stash, tools, questionPicker }: Props) {
  const { control, setValue, getValues } = useFormContext<FieldValues>();
  const parts = (useWatch({ control, name: "parts" }) ?? []) as EditorPart[];
  const part = parts[index];
  const history = useRef<{ questions: EditorQuestion[]; selected: number }[]>([]);
  const [countText, setCountText] = useState<string | null>(null);
  const outline = useContext(OutlineContext);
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
  const max = config.total(part);
  const count = part.questions.length;
  const readOnly = locked && (config.lockedView === "readonly" || kind.layout === "pager");

  /**
   * Changing the type keeps the entered marks; choices follow the new type's shape. A type without
   * choices sets the previous ones aside, and they come back when the type is switched back.
   */
  function changeKind(next: string) {
    const target = kindOf(config, next);
    history.current.length = 0;
    const questions = getValues(questionsPath) as EditorQuestion[];
    if (!target.choices && questions.some((question) => question.choices.length > 0)) stash.choices.set(key, questions.map((question) => detachDraft(question.choices)));
    const kept = stash.choices.get(key);
    if (config.kinds.some((option) => option.value === "essay")) {
      setValue(`parts.${index}.responseMode`, next === "essay" ? "typed" : undefined, { shouldDirty: true });
    }
    setValue(`parts.${index}.kind`, next === "essay" ? "file_upload" : next, { shouldDirty: true });
    setValue(questionsPath, identifyDraft(questions.map((question, position) => ({
      ...question,
      choices: !target.choices ? [] : question.choices.length > 0 ? question.choices : kept?.[position]?.length ? kept[position] : config.blankChoices(target),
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

  const total = (
    <p className="text-right text-sm">
      Part total <span className="font-semibold tabular-nums">{max === null ? "—" : formatScore(max)}</span> {Number(max) === 1 ? "mark" : "marks"}
    </p>
  );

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
    <PartFrame index={index} locked={locked}
      type={(
        <Field className="w-auto">
          <FieldLabel>Type</FieldLabel>
          <Segmented label="Part type" value={kind.value} disabled={locked} onChange={changeKind} className="h-9 max-sm:[&_button]:px-2 max-sm:[&_button]:text-xs"
            options={config.kinds.map((value) => ({ value: value.value, label: value.value === "written_work" ? "Essay" : value.value === "online_questions" ? "Choice" : value.value === "file_upload" ? "Files" : value.label, hint: value.hint }))} />
        </Field>
      )}
      advanced={(
        <div className="flex flex-wrap items-end gap-3">
          {part.responseMode && (
            <Field className="w-auto">
              <FieldLabel>Response for this part</FieldLabel>
              <Segmented label="Response for this part" value={part.responseMode} disabled={locked}
                options={[{ value: "typed", label: "Typed response" }, { value: "upload", label: "File upload" }]}
                onChange={(mode) => setValue(`parts.${index}.responseMode`, mode, { shouldDirty: true })} />
            </Field>
          )}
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
      {locked && !readOnly ? (
        <p className="text-sm text-muted-foreground">{countLabel(kind, count)}</p>
      ) : (
        <QuestionsEditor config={config} partIndex={index} kind={kind} readOnly={readOnly} onResize={resize} onSnapshot={snapshot}
          footer={total} picker={pickerNode} iconPicker={iconPickerNode}
          onEssay={!locked && kind.choices && kind.layout === "pager" ? () => {
            const essay = config.kinds.find((option) => option.value === "essay" || option.value === "written_work");
            if (!essay) return;
            changeKind(essay.value);
            setValue(questionsPath, identifyDraft([config.blankQuestion(essay, "1")]), { shouldDirty: true });
            outline?.select(index, 0);
          } : undefined} />
      )}

      {locked && kind.layout !== "pager" && total}
    </PartFrame>
  );
}
