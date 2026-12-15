import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { SmilePlusIcon } from "@hugeicons/core-free-icons";
import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { emojiSchema, QUICK_REACTIONS, type ReactionSummary } from "../validation";

/**
 * Aggregate emoji counts with the viewer's own reaction highlighted. One reaction per viewer: choosing another
 * replaces it, choosing the same one removes it. Without `onReact` the bar is read-only (staff report preview,
 * withdrawn content). Counts never carry identities.
 */
export function ReactionBar({ summary, onReact, pending, className, names }: {
  summary: ReactionSummary;
  /** Who reacted with each emoji, for viewers allowed to see identities. */
  names?: Record<string, string[]>;
  onReact?: (emoji: string | null) => void;
  pending?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const [error, setError] = useState("");
  const choose = (emoji: string) => {
    if (!onReact) return;
    onReact(summary.myReaction === emoji ? null : emoji);
    setOpen(false); setCustom(""); setError("");
  };
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {summary.reactions.map((reaction) => {
        const mine = summary.myReaction === reaction.emoji;
        const label = `${reaction.emoji} ${reaction.count}${mine ? ", your reaction" : ""}`;
        const who = names?.[reaction.emoji];
        const chip = onReact ? (
          <button key={reaction.emoji} type="button" disabled={pending} aria-pressed={mine} aria-label={label}
            onClick={() => choose(reaction.emoji)}
            className={cn("inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-sm tabular-nums transition-colors disabled:opacity-60",
              mine ? "border-primary/40 bg-primary/10 text-foreground" : "border-transparent bg-muted hover:bg-muted/70")}>
            <span aria-hidden="true">{reaction.emoji}</span><span aria-hidden="true" className="text-xs text-muted-foreground">{reaction.count}</span>
          </button>
        ) : (
          <span key={reaction.emoji} aria-label={label} tabIndex={names?.[reaction.emoji]?.length ? 0 : undefined} className="inline-flex h-7 items-center gap-1 rounded-full bg-muted px-2.5 text-sm tabular-nums">
            <span aria-hidden="true">{reaction.emoji}</span><span aria-hidden="true" className="text-xs text-muted-foreground">{reaction.count}</span>
          </span>
        );
        return who?.length ? (
          <Tooltip key={reaction.emoji} delayDuration={300}>
            <TooltipTrigger asChild>{chip}</TooltipTrigger>
            <TooltipContent className="max-w-64">{who.join(", ")}</TooltipContent>
          </Tooltip>
        ) : chip;
      })}
      {onReact && (
        <Popover open={open} onOpenChange={setOpen}>
          <Tooltip delayDuration={500}>
            <TooltipTrigger asChild>
              <PopoverTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" className="rounded-full text-muted-foreground" aria-label="Add reaction" disabled={pending}>
                  <HugeiconsIcon icon={SmilePlusIcon} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              </PopoverTrigger>
            </TooltipTrigger>
            <TooltipContent>Add reaction</TooltipContent>
          </Tooltip>
          <PopoverContent className="w-64" side="top" align="start">
            <div className="flex flex-wrap gap-1">
              {QUICK_REACTIONS.map((emoji) => (
                <Button key={emoji} type="button" variant={summary.myReaction === emoji ? "secondary" : "ghost"} size="icon-sm" aria-label={`React ${emoji}`}
                  aria-pressed={summary.myReaction === emoji} onClick={() => choose(emoji)}>{emoji}</Button>
              ))}
            </div>
            <form className="mt-2 flex gap-2" onSubmit={(event) => {
              event.preventDefault();
              if (!emojiSchema.safeParse(custom.trim()).success) { setError("Choose an emoji."); return; }
              choose(custom.trim());
            }}>
              <Input aria-label="Emoji" aria-invalid={error ? true : undefined} value={custom} maxLength={16} onChange={(event) => { setCustom(event.target.value); setError(""); }} />
              <Button type="submit" size="sm" disabled={!custom.trim()}>Add</Button>
            </form>
            {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
