import { Fragment, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Controller, useFormContext, useWatch, type FieldValues } from "react-hook-form";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { DragDropVerticalIcon } from "@hugeicons/core-free-icons";
import {
  IconArrowBarToDown, IconArrowBarToUp, IconArrowDown, IconArrowUp,
  IconChevronDown, IconChevronLeft, IconChevronRight, IconChevronUp, IconPlus, IconTrash,
} from "@/components/shared/icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Field, FieldError } from "@/components/ui/field";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { plainText } from "../images/tokens";
import { StepPanel } from "../steps";
import { ChoicesEditor } from "./choices";
import type { EditorQuestion, KindSpec, PartsConfig } from "./config";
import { MarksInput } from "./marks";
import { PlainTextField } from "./text";

type QuestionErrors = { prompt?: { message?: string }; maxScore?: { message?: string }; choices?: { message?: string; root?: { message?: string } } } | undefined;

/** Question numbers shown on narrow screens while the number strip is collapsed. */
const WINDOW = 12;

type Props = {
  config: PartsConfig;
  partIndex: number;
  kind: KindSpec;
  keys: string[];
  readOnly: boolean;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onMove: (from: number, to: number) => void;
  picker?: ReactNode;
  iconPicker?: ReactNode;
  jump?: { index: number; seq: number } | null;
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

/**
 * Questions one card at a time:
 * - Desktop (`lg:`): draggable question outline sidebar on the left with prompt previews and right-click actions, active card on the right.
 * - Narrow screens (`< lg`): compact numbered strip above with right-click context menus.
 */
export function QuestionPager({ config, partIndex, kind, keys, readOnly, onAdd, onRemove, onMove, picker, iconPicker, jump }: Props) {
  const { control, formState: { errors } } = useFormContext<FieldValues>();
  const questions = (useWatch({ control, name: `parts.${partIndex}.questions` }) ?? []) as EditorQuestion[];
  const [selected, setSelected] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [expanded, setExpanded] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [overSide, setOverSide] = useState<"left" | "right" | null>(null);
  const [insetBounds, setInsetBounds] = useState<{ top: number; bottom: number; left: number; right: number } | null>(null);
  const reduce = useReducedMotion();
  // The count can shrink from the advanced settings; stay on the last remaining question.
  const current = Math.min(selected, keys.length - 1);
  const last = current === keys.length - 1;
  const partErrors = (errors.parts as { questions?: QuestionErrors[] }[] | undefined)?.[partIndex]?.questions;
  const first = Math.max(0, Math.min(current - Math.floor(WINDOW / 2), keys.length - WINDOW));
  const visible = expanded || keys.length <= WINDOW
    ? keys.map((_, index) => index)
    : Array.from({ length: WINDOW }, (_, offset) => first + offset);

  function open(index: number) {
    setDirection(index < current ? -1 : 1);
    setSelected(index);
  }

  function moveQuestion(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || from >= keys.length || to >= keys.length) return;
    onMove(from, to);
    if (current === from) setSelected(to);
    else if (from < current && to >= current) setSelected(current - 1);
    else if (from > current && to <= current) setSelected(current + 1);
  }

  function issuesFor(index: number): string[] {
    const question = questions[index];
    const error = partErrors?.[index];
    return [...new Set([
      error?.prompt?.message, error?.maxScore?.message, error?.choices?.message ?? error?.choices?.root?.message,
      ...(question ? config.questionIssues(question, kind) : []),
    ].filter((issue): issue is string => Boolean(issue)))];
  }

  useEffect(() => {
    if (!jump) return;
    setDirection(1);
    setSelected(jump.index);
  }, [jump]);

  return (
    <div className="grid items-start gap-3.5 lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-stretch">
      {/* Desktop draggable outline sidebar */}
      <aside aria-label="Questions outline" className="hidden lg:sticky lg:top-4 lg:flex lg:h-full lg:max-h-[calc(100svh-19.5rem)] lg:min-h-60 lg:flex-col">
        <Card className="flex min-h-0 flex-1 flex-col gap-0 overflow-hidden py-0">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b py-2.5 pr-2 pl-3.5">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">Questions</span>
              <Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-normal tabular-nums">{keys.length}</Badge>
            </div>
            {!readOnly && (
              <div className="flex items-center gap-0.5">
                {iconPicker}
                {keys.length < config.maxQuestions && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label="Add question"
                        onClick={() => { onAdd(); open(keys.length); }}>
                        <IconPlus />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Add question</TooltipContent>
                  </Tooltip>
                )}
              </div>
            )}
          </div>

          <ol className="min-h-0 flex-1 divide-y divide-border/40 overflow-y-auto overscroll-contain">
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
                <QuestionContextMenu key={key} index={index} count={keys.length} readOnly={readOnly} onMove={moveQuestion} onRemove={onRemove}>
                  {withTooltip}
                </QuestionContextMenu>
              );
            })}
          </ol>
        </Card>
      </aside>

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
                  if (target !== null) onRemove(target);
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

      {/* Main editor column */}
      <div className="flex min-w-0 flex-col gap-3">
        {/* Mobile/tablet number strip with right-click context menus */}
        <div className="flex items-start gap-2 lg:hidden">
          <AnimatePresence initial={false} mode="wait">
            <motion.nav key={expanded || keys.length <= WINDOW ? "all" : "window"} aria-label="Questions" className="flex min-w-0 flex-1 flex-wrap gap-1.5 overflow-hidden"
              initial={reduce ? false : { height: 32, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={reduce ? undefined : { height: 32, opacity: 0 }}
              transition={{ duration: 0.18, ease: "easeOut" }}>
              {visible.map((index) => {
                const issues = issuesFor(index);
                const flagged = issues.length > 0;
                const button = (
                  <Button type="button" size="icon-sm" variant={index === current ? "default" : "outline"} aria-current={index === current ? "step" : undefined}
                    aria-label={`Question ${index + 1}${flagged ? `, unfinished: ${issues.join(" ")}` : ""}`} className="relative tabular-nums" onClick={() => open(index)}>
                    {index + 1}
                    {flagged && index !== current && <span aria-hidden="true" className="absolute top-1 right-1 size-1.5 rounded-full bg-destructive" />}
                  </Button>
                );
                const wrapped = (
                  <QuestionContextMenu index={index} count={keys.length} readOnly={readOnly} onMove={moveQuestion} onRemove={onRemove}>
                    {button}
                  </QuestionContextMenu>
                );
                return flagged ? (
                  <Tooltip key={keys[index]} delayDuration={500}>
                    <TooltipTrigger asChild>{wrapped}</TooltipTrigger>
                    <TooltipContent className="max-w-64">
                      <ul className="flex flex-col gap-0.5">{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
                    </TooltipContent>
                  </Tooltip>
                ) : <Fragment key={keys[index]}>{wrapped}</Fragment>;
              })}
              {!readOnly && keys.length < config.maxQuestions && (expanded || visible.at(-1) === keys.length - 1) && (
                <Button type="button" size="icon-sm" variant="ghost" aria-label="Add question" className="text-muted-foreground"
                  onClick={() => { onAdd(); open(keys.length); }}>
                  <IconPlus />
                </Button>
              )}
            </motion.nav>
          </AnimatePresence>
          {keys.length > WINDOW && (
            <Button type="button" variant="ghost" size="sm" className="shrink-0 text-muted-foreground" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? <>Less<IconChevronUp data-icon="inline-end" /></> : <>All {keys.length}<IconChevronDown data-icon="inline-end" /></>}
            </Button>
          )}
        </div>

        <div className="overflow-visible">
          <StepPanel stepKey={String(current)} direction={direction}>
            <QuestionCard config={config} kind={kind} partIndex={partIndex} index={current} readOnly={readOnly} onRemove={() => onRemove(current)} />
          </StepPanel>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="outline" size="sm" disabled={current === 0} onClick={() => open(current - 1)}><IconChevronLeft />Previous</Button>
          <span className="text-sm text-muted-foreground tabular-nums">{current + 1} / {keys.length}</span>
          <div className="flex flex-wrap items-center gap-2">
            {!readOnly && picker && <span className="lg:hidden">{picker}</span>}
            {last && !readOnly ? (
              <Button type="button" variant="outline" size="sm" disabled={keys.length >= config.maxQuestions} onClick={() => { onAdd(); open(keys.length); }}><IconPlus />Add question</Button>
            ) : (
              <Button type="button" variant="outline" size="sm" disabled={last} onClick={() => open(current + 1)}>Next<IconChevronRight /></Button>
            )}
          </div>
        </div>
      </div>
    </div>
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
        : remove && <div className="flex justify-end">{remove}</div>}
      <FieldError>{error?.maxScore?.message ?? error?.choices?.message ?? error?.choices?.root?.message}</FieldError>
    </Card>
  );
}
