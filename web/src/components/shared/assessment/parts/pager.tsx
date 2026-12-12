import { useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Controller, useFormContext, useWatch, type FieldValues } from "react-hook-form";

import { HugeiconsIcon } from "@hugeicons/react";
import { DragDropVerticalIcon } from "@hugeicons/core-free-icons";
import {
  IconArrowBarToDown, IconArrowBarToUp, IconArrowDown, IconArrowUp,
  IconPlus, IconTrash,
} from "@/components/shared/icons";

import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Field, FieldError } from "@/components/ui/field";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { plainText } from "../images/tokens";
import { OutlineContext } from "../outline";
import { ChoicesEditor } from "./choices";
import type { EditorQuestion, KindSpec, PartsConfig } from "./config";
import { MarksInput } from "./marks";
import { PlainTextField } from "./text";

type QuestionErrors = { prompt?: { message?: string }; maxScore?: { message?: string }; choices?: { message?: string; root?: { message?: string } } } | undefined;

type Props = {
  config: PartsConfig;
  partIndex: number;
  kind: KindSpec;
  keys: string[];
  readOnly: boolean;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onMove: (from: number, to: number) => void;
  iconPicker?: ReactNode;
};

/** Context menu shared by desktop sidebar rows and mobile question number boxes. */
function QuestionContextMenu({
  index, count, readOnly, onMove, onRemove, children,
}: {
  index: number;
  count: number;
  readOnly: boolean;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  children: ReactNode;
}) {
  if (readOnly) return <>{children}</>;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <ContextMenuItem disabled={index === 0} onSelect={() => onMove(index, 0)}>
          <IconArrowBarToUp />Move to start
        </ContextMenuItem>
        <ContextMenuItem disabled={index === 0} onSelect={() => onMove(index, index - 1)}>
          <IconArrowUp />Move up
        </ContextMenuItem>
        <ContextMenuItem disabled={index === count - 1} onSelect={() => onMove(index, index + 1)}>
          <IconArrowDown />Move down
        </ContextMenuItem>
        <ContextMenuItem disabled={index === count - 1} onSelect={() => onMove(index, count - 1)}>
          <IconArrowBarToDown />Move to end
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onSelect={() => onRemove(index)}>
          <IconTrash />Remove question
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function QuestionPager({ config, partIndex, kind, keys, readOnly, onAdd, onRemove, onMove, iconPicker }: Props) {
  const { control, formState: { errors } } = useFormContext<FieldValues>();
  const questions = (useWatch({ control, name: `parts.${partIndex}.questions` }) ?? []) as EditorQuestion[];
  const outline = useContext(OutlineContext);
  const selected = outline?.question ?? 0;
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [overSide, setOverSide] = useState<"left" | "right" | null>(null);
  const [insetBounds, setInsetBounds] = useState<{ top: number; bottom: number; left: number; right: number } | null>(null);

  // The count can shrink from the advanced settings; stay on the last remaining question.
  const current = Math.min(selected, keys.length - 1);

  const rows = outline?.rows;
  useLayoutEffect(() => {
    const row = rows?.querySelector<HTMLElement>('[aria-current="step"]');
    if (row && row.offsetHeight) row.scrollIntoView({ block: "nearest" });
  }, [rows, current, outline?.mobile]);

  function remove(index: number) {
    onRemove(index);
    open(Math.max(0, Math.min(current - Number(index < current), keys.length - 2)));
  }

  const partErrors = (errors.parts as { questions?: QuestionErrors[] }[] | undefined)?.[partIndex]?.questions;
  function open(index: number) {
    outline?.select(partIndex, index);
  }

  function moveQuestion(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || from >= keys.length || to >= keys.length) return;
    onMove(from, to);
    if (current === from) open(to);
    else if (from < current && to >= current) open(current - 1);
    else if (from > current && to <= current) open(current + 1);
  }

  function issuesFor(index: number): string[] {
    const question = questions[index];
    const error = partErrors?.[index];
    return [...new Set([
      error?.prompt?.message, error?.maxScore?.message, error?.choices?.message ?? error?.choices?.root?.message,
      ...(question ? config.questionIssues(question, kind) : []),
    ].filter((issue): issue is string => Boolean(issue)))];
  }

  return (
    <>
      {outline?.tools && !readOnly && createPortal(
        <>
          {iconPicker}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" size="icon-sm" variant="ghost" aria-label="Add question" disabled={keys.length >= config.maxQuestions}
                onClick={() => { onAdd(); open(keys.length); }}><IconPlus /></Button>
            </TooltipTrigger>
            <TooltipContent>Add question</TooltipContent>
          </Tooltip>
        </>, outline.tools)}
      {outline?.rows && createPortal(
          <ol className="divide-y divide-border/40">
            {keys.map((key, index) => {
              const question = questions[index];
              const issues = issuesFor(index);
              const flagged = issues.length > 0;
              const active = index === current;
              const preview = question?.prompt ? plainText(question.prompt).trim() : "";
              const marks = question?.maxScore?.trim();
              const isDropTarget = dropIndex === index && dragIndex !== null && dragIndex !== index;

              const row = (
                <li
                  draggable={!readOnly}
                  onDragStart={(event) => {
                    if (readOnly) return;
                    const inset = document.querySelector<HTMLElement>("[data-slot='sidebar-inset']");
                    if (inset) {
                      const rect = inset.getBoundingClientRect();
                      setInsetBounds({
                        top: Math.max(rect.top, 0),
                        bottom: Math.max(window.innerHeight - rect.bottom, 0),
                        left: rect.left,
                        right: Math.max(window.innerWidth - rect.right, 0),
                      });
                    } else {
                      setInsetBounds({ top: 0, bottom: 0, left: 0, right: 0 });
                    }
                    setDragIndex(index);
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", String(index));
                  }}
                  onDragOver={(event) => {
                    if (readOnly || dragIndex === null) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    if (overSide !== null) setOverSide(null);
                    if (dropIndex !== index) setDropIndex(index);
                  }}
                  onDrop={(event) => {
                    if (readOnly || dragIndex === null) return;
                    event.preventDefault();
                    moveQuestion(dragIndex, index);
                    setDragIndex(null);
                    setDropIndex(null);
                    setOverSide(null);
                  }}
                  onDragEnd={() => { setDragIndex(null); setDropIndex(null); setOverSide(null); }}
                  className={cn(
                    "group relative transition-colors",
                    active ? "bg-muted/75 dark:bg-muted/50" : "hover:bg-muted/40",
                    dragIndex === index && "opacity-45",
                    isDropTarget && "ring-2 ring-primary/70 ring-inset",
                  )}>
                  <button
                    type="button"
                    aria-current={active ? "step" : undefined}
                    onClick={() => open(index)}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-start outline-none focus-visible:bg-muted/60">
                    <span className={cn(
                      "relative flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-medium tabular-nums",
                      active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                    )}>
                      {index + 1}
                      {flagged && !active && <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-destructive" />}
                    </span>
                    <span dir="auto" className={cn("min-w-0 flex-1 truncate text-xs", preview ? "text-foreground" : "text-muted-foreground italic")}>
                      {preview || "Untitled question"}
                    </span>
                    <span className="relative flex shrink-0 items-center justify-end">
                      {marks && (
                        <span className={cn("text-[11px] text-muted-foreground tabular-nums", !readOnly && "transition-opacity group-hover:opacity-0")}>
                          {marks}m
                        </span>
                      )}
                      {!readOnly && (
                        <HugeiconsIcon icon={DragDropVerticalIcon} strokeWidth={1.5}
                          className="absolute right-0 size-3.5 cursor-grab text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                          aria-hidden="true" />
                      )}
                    </span>
                  </button>
                </li>
              );

              const withTooltip = flagged ? (
                <Tooltip delayDuration={450}>
                  <TooltipTrigger asChild>{row}</TooltipTrigger>
                  <TooltipContent side="right" className="max-w-60">
                    <ul className="flex flex-col gap-0.5">{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
                  </TooltipContent>
                </Tooltip>
              ) : row;

              return (
                <QuestionContextMenu key={key} index={index} count={keys.length} readOnly={readOnly} onMove={moveQuestion} onRemove={remove}>
                  {withTooltip}
                </QuestionContextMenu>
              );
            })}
          </ol>, outline.rows)}

      {/* Subtle red-glow delete zones along the far-left & far-right edges of the sidebar inset while dragging */}
      {!readOnly && dragIndex !== null && insetBounds && typeof document !== "undefined" && createPortal(
        <>
          {(["left", "right"] as const).map((side) => {
            const active = overSide === side;
            return (
              <div
                key={side}
                role="region"
                aria-label={`Drop on ${side} edge to remove question`}
                style={{
                  top: insetBounds.top,
                  bottom: insetBounds.bottom,
                  ...(side === "left" ? { left: insetBounds.left } : { right: insetBounds.right }),
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  if (dropIndex !== null) setDropIndex(null);
                  if (overSide !== side) setOverSide(side);
                }}
                onDragLeave={() => { if (overSide === side) setOverSide(null); }}
                onDrop={(event) => {
                  event.preventDefault();
                  const target = dragIndex;
                  setDragIndex(null);
                  setDropIndex(null);
                  setOverSide(null);
                  if (target !== null) remove(target);
                }}
                className={cn(
                  "fixed z-40 flex items-center transition-all duration-200",
                  side === "left"
                    ? "justify-start rounded-l-xl bg-gradient-to-r pl-2"
                    : "justify-end rounded-r-xl bg-gradient-to-l pr-2",
                  active
                    ? "w-14 from-destructive/25 via-destructive/8 to-transparent"
                    : "w-8 from-destructive/12 via-destructive/[0.03] to-transparent",
                )}>
                <div className={cn(
                  "pointer-events-none flex size-8 items-center justify-center rounded-full border border-destructive/30 bg-background/90 text-destructive shadow-sm backdrop-blur-sm transition-all duration-150",
                  active ? "scale-100 opacity-100" : "scale-75 opacity-0",
                )}>
                  <IconTrash className="size-4" aria-hidden="true" />
                </div>
              </div>
            );
          })}
        </>,
        document.querySelector<HTMLElement>("[data-slot='sidebar-inset']") ?? document.body,
      )}

      <QuestionCard key={keys[current]} config={config} kind={kind} partIndex={partIndex} index={current} readOnly={readOnly} onRemove={() => remove(current)} />
    </>
  );
}

/** A question: its text, the choices with the correct one marked (when its type has them), and its marks. */
function QuestionCard({ config, kind, partIndex, index, readOnly, onRemove }: { config: PartsConfig; kind: KindSpec; partIndex: number; index: number; readOnly: boolean; onRemove: () => void }) {
  const { control, formState: { errors } } = useFormContext<FieldValues>();
  const path = `parts.${partIndex}.questions.${index}`;
  const question = useWatch({ control, name: path }) as EditorQuestion | undefined;
  const error = (errors.parts as { questions?: { prompt?: { message?: string }; maxScore?: { message?: string }; choices?: { message?: string; root?: { message?: string } } }[] }[] | undefined)?.[partIndex]?.questions?.[index];
  const id = `part-${partIndex}-question-${index}`;
  const room = question ? config.imageRoom?.(question) ?? 0 : 0;
  const Text = config.TextField ?? PlainTextField;
  const remove = !readOnly && (
    <Button type="button" variant="ghost" size="sm" className="text-destructive/80 hover:text-destructive" onClick={onRemove}>
      <IconTrash />Remove question
    </Button>
  );
  return (
    <Card className="gap-3 p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">Question {index + 1}</span>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Marks</span>
          <MarksInput partIndex={partIndex} index={index} noun="question" small disabled={readOnly} />
        </div>
      </div>
      <Field data-invalid={Boolean(error?.prompt) || undefined}>
        <Controller control={control} name={`${path}.prompt`}
          render={({ field, fieldState }) => (
            <Text id={`${id}-prompt`} multiline room={room} readOnly={readOnly} aria-label={`Question ${index + 1} text`} placeholder={config.promptPlaceholder}
              aria-invalid={fieldState.invalid || undefined} value={field.value} onChange={field.onChange} onBlur={field.onBlur} />
          )} />
        <FieldError>{error?.prompt?.message}</FieldError>
      </Field>
      {kind.choices
        ? <ChoicesEditor config={config} partIndex={partIndex} questionIndex={index} room={room} readOnly={readOnly} trailing={remove || undefined} />
        : <>
            <div className="flex items-center justify-between text-sm">
              <label htmlFor={`${id}-model`}>Model answer</label>
              <span className="text-xs text-muted-foreground">Manual marking</span>
            </div>
            <Controller control={control} name={`${path}.modelAnswer`} render={({ field, fieldState }) => (
              <Field>
                <Textarea {...field} id={`${id}-model`} value={field.value ?? ""} readOnly={readOnly} maxLength={10000} className="min-h-28 bg-muted/45" />
                <FieldError>{fieldState.error?.message}</FieldError>
              </Field>
            )} />
            {remove && <div className="flex justify-end">{remove}</div>}
          </>}
      <FieldError>{error?.maxScore?.message ?? error?.choices?.message ?? error?.choices?.root?.message}</FieldError>
    </Card>
  );
}
