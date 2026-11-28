import { useState } from "react";
import { ArrowLeft01Icon, Cancel01Icon, Link01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@/components/ui/badge";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { useConcernLifecycle } from "../commands";
import { useConcernLinkCandidates, useConcernLinks, type ConcernScope } from "../queries";
import { CONCERN_LINK_KINDS, type ConcernLink, type ConcernLinkKind } from "../validation";
import { ConcernFeedback } from "./feedback";
import { ConcernIconButton } from "./icon-button";

const KIND_LABELS: Record<ConcernLinkKind, string> = {
  student: "Student", group: "Group", session: "Session", schedule: "Schedule", assignment: "Assignment", content_unit: "Content unit",
};

type Props = { scope: ConcernScope; concernId: string; editable: boolean; lifecycle: ReturnType<typeof useConcernLifecycle> };

function useChange() {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const run = (call: Promise<{ ok: boolean }>) => {
    setPending(true); setFailed(false);
    void call.then((result) => { setPending(false); setFailed(!result.ok); });
  };
  return { pending, failed, run };
}

/** Header action: picks a record type, then searches that type's records to link. */
export function ConcernLinkPicker({ scope, concernId, lifecycle }: Omit<Props, "editable">) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ConcernLinkKind | null>(null);
  const [input, setInput] = useState("");
  const { pending, failed, run } = useChange();
  const candidates = useConcernLinkCandidates(scope, concernId, open ? kind : null, input);
  const choose = (next: ConcernLinkKind | null) => { setKind(next); setInput(""); };
  const items = (candidates.data ?? []).filter((item) => item.kind === kind);
  return <>
    <Popover open={open} onOpenChange={(value) => { setOpen(value); if (!value) choose(null); }}>
      <PopoverTrigger asChild><ConcernIconButton label="Link a record" icon={Link01Icon} disabled={pending} /></PopoverTrigger>
      <PopoverContent className="p-0" align="end">
        {kind === null
          ? <Command label="Record type"><CommandList>{CONCERN_LINK_KINDS.map((value) =>
            <CommandItem key={value} value={value} onSelect={() => choose(value)}>{KIND_LABELS[value]}</CommandItem>)}</CommandList></Command>
          : <Command label={`Find ${KIND_LABELS[kind].toLowerCase()}`} shouldFilter={false}>
            <CommandInput aria-label={`Find ${KIND_LABELS[kind].toLowerCase()}`} value={input} onValueChange={setInput} />
            <CommandList>
              <CommandItem value="back" onSelect={() => choose(null)}><HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} aria-hidden="true" />{KIND_LABELS[kind]}</CommandItem>
              {candidates.isError ? <ConcernFeedback retry={() => void candidates.refetch()}>Could not load records</ConcernFeedback>
                : candidates.isLoading ? <ConcernFeedback>Loading…</ConcernFeedback>
                : <CommandEmpty>No records</CommandEmpty>}
              {items.map((item) => <CommandItem key={item.id} value={item.id} onSelect={() => { setOpen(false); choose(null); run(lifecycle.link(item.kind, item.id)); }}>
                <span className="break-words" dir="auto">{item.label ?? KIND_LABELS[item.kind]}</span></CommandItem>)}
            </CommandList></Command>}
      </PopoverContent></Popover>
    {failed && <span role="alert">Could not link record</span>}
  </>;
}

/** Academy records linked to the concern; participants unlink them while it is ongoing. */
export function ConcernLinkList({ scope, concernId, editable, lifecycle, active }: Props & { active: boolean }) {
  const links = useConcernLinks(scope, concernId, active);
  const { pending, failed, run } = useChange();
  if (!links.data?.length && !failed) return null;
  return <div className="flex shrink-0 flex-wrap items-center gap-1 border-b px-4 py-2 text-xs">
    {!!links.data?.length && <ul aria-label="Linked records" className="flex flex-wrap gap-1">
      {links.data.map((link) => <li key={`${link.kind}:${link.id}`}><LinkBadge link={link} onRemove={editable ? () => run(lifecycle.unlink(link.kind, link.id)) : undefined} disabled={pending} /></li>)}
    </ul>}
    {failed && <span role="alert" className="text-destructive">Could not unlink record</span>}
  </div>;
}

function LinkBadge({ link, onRemove, disabled }: { link: ConcernLink; onRemove?: () => void; disabled: boolean }) {
  const name = link.label ?? "Unavailable";
  return <Badge variant="secondary" className="max-w-full gap-1">
    <span className="text-muted-foreground">{KIND_LABELS[link.kind]}</span><span className="truncate" dir="auto">{name}</span>
    {onRemove && <button type="button" aria-label={`Unlink ${name}`} disabled={disabled} onClick={onRemove} className="rounded-sm opacity-70 hover:opacity-100 disabled:pointer-events-none">
      <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} className="size-3" aria-hidden="true" /></button>}
  </Badge>;
}
