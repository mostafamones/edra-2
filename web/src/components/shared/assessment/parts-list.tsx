import { useContext, useState } from "react";
import { useFieldArray, useFormContext, useWatch, type FieldValues } from "react-hook-form";
import { toast } from "sonner";
import { IconSettings, IconPlus, IconChevronDown, IconArrowDown, IconArrowUp, IconChevronRight, IconCopy, IconDots, IconTrash, type Icon } from "@/components/shared/icons";

import { cn } from "@/lib/utils";
import { detachDraft, identifyDraft } from "./authoring";
import { OutlineContext } from "./outline";
import { QuestionRows } from "./parts/pager";
import { kindOf, type EditorQuestion, type PartsConfig } from "./parts/config";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FieldError } from "@/components/ui/field";
import { formatScore } from "@/lib/score";

/** The outline and review share one readiness summary per part. */
export type PartSummary = { title: string; subtitle: string; max: string | null; unfinished: boolean; icon: Icon };

type Props<P> = {
  config: PartsConfig;
  locked: boolean;
  onEdit: (index: number) => void;
  maxParts: number;
  /** The fewest parts that may remain; removing is disabled at this count. */
  minParts: number;
  summarize: (part: P, index: number) => PartSummary;
  create: (position: number) => P;
  /** A copy without stored ids, so it saves as a new part (an autosave may already have removed the original). */
  detach: (part: P) => P;
  total: (parts: P[]) => string | null;
};

/** One scroll container for all parts. The active pager supplies its draggable rows and tools. */
export function PartsList<P extends { _draftId?: string; title: string; questions: EditorQuestion[]; kind: string; responseMode?: string }>(props: Props<P>) {
  const { config, locked, onEdit, maxParts, minParts, summarize, create, detach, total } = props;
  const { control, getValues, setValue, formState: { errors } } = useFormContext<FieldValues>();
  const { fields, append, insert, remove, move } = useFieldArray({ control, name: "parts", keyName: "key" });
  const parts = (useWatch({ control, name: "parts" }) ?? []) as P[];
  const outline = useContext(OutlineContext);
  const [collapsed, setCollapsed] = useState(new Set<string>());
  if (!outline) throw new Error("The assessment outline requires a form shell.");
  const { setSettingsOpen, mobile, setMobile, mountRows, mountTools, active: activeIndex, select } = outline;
  const sum = total(parts);
  const count = parts.reduce((total, part) => total + part.questions.length, 0);

  function addPart() {
    append(identifyDraft([create(fields.length + 1)])[0], { shouldFocus: false });
    onEdit(fields.length);
    setMobile(false);
  }

  function copy(part: P) {
    const copy = detach(part);
    if (copy.responseMode === "typed") copy.responseMode = "upload";
    return identifyDraft([copy])[0];
  }
  return (
    <aside aria-label="Questions outline" className="min-w-0 lg:sticky lg:top-[calc(var(--header-height,4rem)+1rem)]">
      <Card className="gap-0 overflow-hidden py-0 lg:h-[calc(100svh-var(--header-height,4rem)-2*var(--page-padding-y)-6.5rem)] lg:min-h-48">
        <div className="flex min-h-12 items-center justify-between border-b py-2 pr-2 pl-3">
          <span className="hidden text-sm font-medium lg:block">Questions</span>
          <Button type="button" className="lg:hidden" size="sm" variant="ghost" aria-expanded={mobile} onClick={() => setMobile(!mobile)}>Questions<IconChevronDown /></Button>
          <div className="flex items-center" ref={mountTools} />
        </div>
        <div className={cn("min-h-0 overflow-y-auto overscroll-contain max-lg:max-h-64 lg:block lg:flex-1", !mobile && fields.length > 0 && "hidden")}>
          {fields.map((field, index) => {
            const part = parts[index];
            if (!part) return null;
            const { title, unfinished } = summarize(part, index);
            const active = index === activeIndex;
            const kind = kindOf(config, part.responseMode ? "essay" : part.kind);
            const hasPrompts = part.kind !== "legacy" && kind.layout === "pager";
            const closed = hasPrompts && collapsed.has(field.key);
            return (
              <div key={field.key} className="border-border/70 not-first:border-t">
                <div className={cn("flex items-center gap-1 px-2 py-1.5", active && "bg-muted/30")}>
                  <Button type="button" variant="ghost" aria-expanded={hasPrompts ? !closed : undefined}
                    className={cn("h-8 min-w-0 flex-1 justify-start gap-1.5 px-2 aria-expanded:bg-transparent aria-expanded:hover:bg-muted",
                      active ? "font-semibold" : "font-medium text-foreground/80 aria-expanded:text-foreground/80")}
                    onClick={() => {
                      if (!hasPrompts) return onEdit(index);
                      const next = new Set(collapsed);
                      if (active && !closed) next.add(field.key);
                      else next.delete(field.key);
                      setCollapsed(next);
                      if (!active) onEdit(index);
                    }}>
                    <span className="truncate">{title}</span>
                    {hasPrompts && (closed ? <IconChevronRight className="size-3 text-muted-foreground/60" /> : <IconChevronDown className="size-3 text-muted-foreground/60" />)}
                  </Button>
                  {unfinished && <span role="img" aria-label="Unfinished" className="mx-1 size-1.5 shrink-0 rounded-full bg-destructive" />}
                  {!locked && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Actions for part ${index + 1}`}><IconDots /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => { if (!active) onEdit(index); setSettingsOpen(true); }}>
                          <IconSettings />Settings
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem disabled={index === 0} onSelect={() => { move(index, index - 1); onEdit(index - 1); }}><IconArrowUp />Move up</DropdownMenuItem>
                        <DropdownMenuItem disabled={index === fields.length - 1} onSelect={() => { move(index, index + 1); onEdit(index + 1); }}><IconArrowDown />Move down</DropdownMenuItem>
                        <DropdownMenuItem disabled={fields.length >= maxParts} onSelect={() => { insert(index + 1, { ...copy(part), title: `${part.title} (copy)`.slice(0, 200) }); onEdit(index + 1); }}><IconCopy />Duplicate</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" disabled={fields.length <= minParts} onSelect={() => {
                          remove(index); onEdit(Math.max(0, index - 1));
                          toast(`${title} removed`, { action: { label: "Undo", onClick: () => insert(index, copy(part)) } });
                        }}><IconTrash />Remove</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
                <div hidden={closed}>
                  {active ? (
                    <div ref={mountRows} />
                  ) : hasPrompts && (
                    <QuestionRows config={config} kind={kind} partIndex={index} questions={part.questions} keys={part.questions.map((q, i) => q._draftId ?? q.id ?? String(i))}
                      current={-1} readOnly={locked} open={(q) => select(index, q)}
                      onMove={(from, to) => {
                        const next = [...part.questions];
                        next.splice(to, 0, ...next.splice(from, 1));
                        setValue(`parts.${index}.questions`, next, { shouldDirty: true });
                      }}
                      remove={(q) => {
                        const removed = part.questions[q];
                        setValue(`parts.${index}.questions`, part.questions.filter((_, i) => i !== q), { shouldDirty: true });
                        toast("Question removed", { action: { label: "Undo", onClick: () => {
                          const live = getValues("parts") as P[];
                          const position = part._draftId ? live.findIndex((entry) => entry._draftId === part._draftId) : index;
                          if (!live[position] || live[position].kind !== part.kind || live[position].responseMode !== part.responseMode) return;
                          const next = [...live[position].questions];
                          next.splice(q, 0, identifyDraft([detachDraft(removed)])[0]);
                          setValue(`parts.${position}.questions`, next, { shouldDirty: true });
                        } } });
                      }} />
                  )}
                </div>
              </div>
            );
          })}
          {!locked && fields.length < maxParts && parts.every((part) => part.kind === "legacy" || part.questions.length > 0) && (
            <Button type="button" size="xs" variant="ghost" className="m-2 font-normal text-muted-foreground/80"
              onClick={addPart}><IconPlus />Add part</Button>
          )}
        </div>
        <FieldError>{(errors.parts?.message ?? errors.parts?.root?.message) as string | undefined}</FieldError>
        <div className="flex items-center justify-between border-t p-2">
          <span className="pl-1 text-xs text-muted-foreground tabular-nums">{count} {count === 1 ? "question" : "questions"}</span>
          <span className="pr-1 text-xs text-muted-foreground tabular-nums">{sum === null ? "—" : formatScore(sum)} {Number(sum) === 1 ? "mark" : "marks"}</span>
        </div>
      </Card>
    </aside>
  );
}
