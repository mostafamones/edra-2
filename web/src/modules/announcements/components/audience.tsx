import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { fetchAudienceOptions } from "../actions";
import { announcementKeys } from "../queries";
import type { AudienceOption, Target, TargetKind } from "../validation";

export const KIND_LABELS: Record<TargetKind, string> = {
  academy: "Entire academy", level: "Grade", group: "Group", session: "Session", class: "Class", assignment: "Assignment", exam: "Exam",
  student: "Student", staff: "Staff",
};
const SEARCH_KINDS = ["level", "group", "session", "class", "assignment", "exam", "student"] as const;
const ANY = "any";

/** A chip label for one selected target. */
export const targetLabel = (target: Target) => target.kind === "academy" || target.kind === "staff" ? KIND_LABELS[target.kind] : `${target.label ?? KIND_LABELS[target.kind]}`;
const sameTarget = (a: Target, b: { kind: string; id?: string | null }) => a.kind === b.kind && (a.id ?? null) === (b.id ?? null);

function useDebounced<T>(value: T, delay: number) {
  const [current, setCurrent] = useState(value);
  useEffect(() => { const timer = setTimeout(() => setCurrent(value), delay); return () => clearTimeout(timer); }, [value, delay]);
  return current;
}

/**
 * Student-based audience selection: searchable grades, groups, sessions, classes, assessments and students, kept as
 * removable chips while searching. Entire academy is offered only to management. The server limits instructors to
 * their assigned scope and checks every selection again when previewing counts and publishing.
 */
export function AudiencePicker({ academyId, userId, value, onChange, manager, disabled, invalid }: {
  academyId: string; userId: string; value: Target[]; onChange: (targets: Target[]) => void; manager: boolean; disabled?: boolean; invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<(typeof SEARCH_KINDS)[number] | typeof ANY>(ANY);
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim(), 250);
  const options = useQuery({
    queryKey: announcementKeys.options(userId, academyId, kind === ANY ? null : kind, query),
    queryFn: async () => {
      const result = await fetchAudienceOptions({ academyId, query, kind: kind === ANY ? null : kind });
      if (!result.ok) throw new Error(result.message);
      return result.data;
    },
    enabled: open, placeholderData: keepPreviousData, staleTime: 30_000,
  });
  const academyWide = value.some((target) => target.kind === "academy");
  const toggle = (option: Pick<AudienceOption, "kind" | "id" | "label">) => {
    const target: Target = { kind: option.kind, id: option.kind === "academy" ? null : option.id, label: option.label };
    onChange(value.some((entry) => sameTarget(entry, target)) ? value.filter((entry) => !sameTarget(entry, target)) : [...value, target]);
  };
  const grouped = SEARCH_KINDS.map((entry) => ({ kind: entry, items: (options.data ?? []).filter((option) => option.kind === entry) }))
    .filter((group) => group.items.length > 0);

  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <ul aria-label="Selected audience" className="flex flex-wrap gap-1.5">
          {value.map((target) => (
            <li key={`${target.kind}:${target.id ?? ""}`}>
              <Badge variant="secondary" className="h-7 gap-1 pe-1 text-sm font-normal">
                <span className="text-muted-foreground">{target.kind === "academy" ? "" : `${KIND_LABELS[target.kind]} · `}</span>
                <span dir="auto" className="max-w-56 truncate">{targetLabel(target)}</span>
                <Button type="button" variant="ghost" size="icon-xs" className="rounded-full" disabled={disabled} aria-label={`Remove ${targetLabel(target)}`}
                  onClick={() => onChange(value.filter((entry) => !sameTarget(entry, target)))}>
                  <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              </Badge>
            </li>
          ))}
        </ul>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" size="sm" className="self-start" disabled={disabled} aria-invalid={invalid || undefined}>
            <HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} aria-hidden="true" />Add audience
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(26rem,calc(100vw-2rem))] p-0">
          <Command shouldFilter={false}>
            <div className="flex items-center gap-2 border-b p-2">
              <Select value={kind} onValueChange={(next) => setKind(next as typeof kind)}>
                <SelectTrigger size="sm" aria-label="Audience type" className="w-36 shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>All types</SelectItem>
                  {SEARCH_KINDS.map((entry) => <SelectItem key={entry} value={entry}>{KIND_LABELS[entry]}</SelectItem>)}
                </SelectContent>
              </Select>
              <div className="min-w-0 flex-1"><CommandInput value={search} onValueChange={setSearch} placeholder="Search" aria-label="Search audience" /></div>
            </div>
            <CommandList className="max-h-80">
              {options.isError ? <div role="alert" className="p-4 text-sm text-destructive">Couldn’t load options</div>
                : options.isPending ? <div role="status" className="p-4 text-sm text-muted-foreground">Loading…</div>
                : <CommandEmpty>No matches</CommandEmpty>}
              {manager && kind === ANY && !query && (
                <CommandGroup>
                  <CommandItem value="academy" onSelect={() => toggle({ kind: "academy", id: "", label: KIND_LABELS.academy })} data-checked={academyWide}>
                    <span className="flex-1">Entire academy</span>{academyWide && <span className="text-xs text-muted-foreground">Selected</span>}
                  </CommandItem>
                </CommandGroup>
              )}
              {grouped.map((group) => (
                <CommandGroup key={group.kind} heading={KIND_LABELS[group.kind]}>
                  {group.items.map((option) => {
                    const selected = value.some((entry) => sameTarget(entry, option));
                    return (
                      <CommandItem key={`${option.kind}:${option.id}`} value={`${option.kind}:${option.id}`} onSelect={() => toggle(option)} data-checked={selected}>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span dir="auto" className="truncate">{option.label}</span>
                          {option.detail && <span dir="auto" className="truncate text-xs text-muted-foreground">{option.detail}</span>}
                        </span>
                        {selected && <span className="text-xs text-muted-foreground">Selected</span>}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
