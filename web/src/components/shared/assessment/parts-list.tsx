import { useContext, useState } from "react";
import { useFieldArray, useFormContext, useWatch, type FieldValues } from "react-hook-form";
import { toast } from "sonner";
import { IconPlus, IconChevronDown, IconArrowDown, IconArrowUp, IconChevronRight, IconCopy, IconDots, IconTrash, type Icon } from "@/components/shared/icons";

import { cn } from "@/lib/utils";
import { identifyDraft } from "./authoring";
import { OutlineContext } from "./outline";
import { plainText } from "./images/tokens";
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
  locked: boolean;
  onEdit: (index: number) => void;
  maxParts: number;
  /** The fewest parts that may remain; removing is disabled at this count. */
  minParts: number;
  summarize: (part: P, index: number) => PartSummary;
  /** The part types an author can add, each as a button. */
  kinds: { value: string; label: string; icon: Icon }[];
  create: (kind: string, position: number) => P;
  /** A copy without stored ids, so it saves as a new part (an autosave may already have removed the original). */
  detach: (part: P) => P;
  total: (parts: P[]) => string | null;
};

/** One scroll container for all parts. The active pager supplies its draggable rows and tools. */
export function PartsList<P extends { title: string; questions: { prompt: string }[]; kind: string; responseMode?: string }>(props: Props<P>) {
  const { locked, onEdit, maxParts, minParts, summarize, kinds, create, detach, total } = props;
  const { control, formState: { errors } } = useFormContext<FieldValues>();
  const { fields, append, insert, remove, move } = useFieldArray({ control, name: "parts", keyName: "key" });
  const parts = (useWatch({ control, name: "parts" }) ?? []) as P[];
  const outline = useContext(OutlineContext);
  const [collapsed, setCollapsed] = useState(new Set<string>());
  if (!outline) throw new Error("The assessment outline requires a form shell.");
  const { mobile, setMobile, mountRows, mountTools, active: activeIndex, select } = outline;
  const sum = total(parts);

  function copy(part: P) {
    return identifyDraft([detach(part)])[0];
  }
  return (
    <aside aria-label="Questions outline" className="min-w-0 lg:sticky lg:top-4">
      <Card className="gap-0 overflow-hidden py-0 lg:h-[calc(100svh-12rem)] lg:min-h-64">
        <div className="flex items-center justify-between border-b py-2 pr-2 pl-3">
          <span className="hidden text-sm font-medium lg:block">Questions</span>
          <Button type="button" className="lg:hidden" size="sm" variant="ghost" aria-expanded={mobile} onClick={() => setMobile(!mobile)}>Questions<IconChevronDown /></Button>
          <div className="flex items-center" ref={mountTools} />
        </div>
        <div className={cn("min-h-0 overflow-y-auto overscroll-contain max-lg:max-h-64 lg:block lg:flex-1", !mobile && "hidden")}>
          {fields.map((field, index) => {
            const part = parts[index];
            if (!part) return null;
            const { title, unfinished } = summarize(part, index);
            const active = index === activeIndex;
            const closed = collapsed.has(field.key);
            const hasPrompts = part.kind === "online_questions" || part.kind === "question_sheet" || part.kind === "written_work" || part.responseMode;
            return (
              <div key={field.key}>
                <div className="flex items-center gap-1 px-2 py-1">
                  <Button type="button" variant="ghost" size="icon-xs" aria-expanded={!closed} aria-label={`${closed ? "Expand" : "Collapse"} ${title}`}
                    onClick={() => { const next = new Set(collapsed); if (closed) next.delete(field.key); else next.add(field.key); setCollapsed(next); }}>
                    {closed ? <IconChevronRight /> : <IconChevronDown />}
                  </Button>
                  <button type="button" className={cn("min-w-0 flex-1 truncate py-2 text-left text-sm font-medium", active && "text-primary")}
                    onClick={() => {
                      if (closed) { const next = new Set(collapsed); next.delete(field.key); setCollapsed(next); }
                      if (!active) onEdit(index);
                      setMobile(false);
                    }}>{title}</button>
                  {unfinished && <span aria-label="Unfinished" className="size-1.5 rounded-full bg-destructive" />}
                  {!locked && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="ghost" size="icon-sm" className="relative z-10" aria-label={`Actions for part ${index + 1}`}><IconDots /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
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
                  ) : hasPrompts && part.questions.map((question, q) => (
                    <button key={q} type="button" className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs hover:bg-muted/50"
                      onClick={() => { select(index, q); setMobile(false); }}>
                      <span className="grid size-6 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">{q + 1}</span>
                      <span className="truncate">{plainText(question.prompt) || "Untitled question"}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <FieldError>{(errors.parts?.message ?? errors.parts?.root?.message) as string | undefined}</FieldError>
        <div className="flex items-center justify-between border-t p-2">
          {!locked && fields.length < maxParts && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button type="button" size="sm" variant="ghost"><IconPlus />Add part</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {kinds.map((kind) => <DropdownMenuItem key={kind.value} onSelect={() => {
                  append(identifyDraft([create(kind.value, fields.length + 1)])[0], { shouldFocus: false });
                  onEdit(fields.length);
                  setMobile(false);
                }}><kind.icon />{kind.value === "written_work" ? "Essay" : kind.label}</DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <span className="pr-1 text-xs text-muted-foreground tabular-nums">{sum === null ? "—" : formatScore(sum)} {Number(sum) === 1 ? "mark" : "marks"}</span>
        </div>
      </Card>
    </aside>
  );
}
