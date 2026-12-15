import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import {
  Combobox, ComboboxChip, ComboboxChips, ComboboxChipsInput, ComboboxContent, ComboboxEmpty, ComboboxItem, ComboboxList, ComboboxValue, useComboboxAnchor,
} from "@/components/ui/combobox";

import { fetchAudienceOptions } from "../actions";
import { announcementKeys } from "../queries";
import type { Target, TargetKind } from "../validation";

export const KIND_LABELS: Record<TargetKind, string> = {
  academy: "Entire academy", level: "Grade", group: "Group", session: "Session", class: "Class", assignment: "Assignment", exam: "Exam",
  student: "Student", staff: "Staff",
};

/** A chip label for one selected target. */
export const targetLabel = (target: Target) => target.kind === "academy" ? KIND_LABELS.academy : target.kind === "staff" ? "All staff"
  : `${target.label ?? KIND_LABELS[target.kind]}`;

type Option = { key: string; kind: TargetKind; id: string | null; label: string; detail: string | null };
const keyOf = (kind: string, id: string | null | undefined) => `${kind}:${id ?? ""}`;
const toOption = (target: Target): Option => ({ key: keyOf(target.kind, target.id), kind: target.kind, id: target.id ?? null, label: targetLabel(target), detail: null });

function useDebounced<T>(value: T, delay: number) {
  const [current, setCurrent] = useState(value);
  useEffect(() => { const timer = setTimeout(() => setCurrent(value), delay); return () => clearTimeout(timer); }, [value, delay]);
  return current;
}

/**
 * Audience as a multi-select combobox: each choice becomes a chip inside the field and is removed from it. Options are
 * searched on the server (grades, groups, sessions, classes, assessments, students); Entire academy and All staff are
 * offered to management only. Staff is its own audience: choosing it replaces student selections and the reverse. The
 * server limits instructors to their assigned scope and checks every selection again when counting and publishing.
 */
export function AudiencePicker({ academyId, userId, value, onChange, manager, disabled, invalid, id }: {
  academyId: string; userId: string; value: Target[]; onChange: (targets: Target[]) => void; manager: boolean; disabled?: boolean; invalid?: boolean; id?: string;
}) {
  const anchor = useComboboxAnchor();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim(), 250);
  const options = useQuery({
    queryKey: announcementKeys.options(userId, academyId, null, query),
    queryFn: async () => {
      const result = await fetchAudienceOptions({ academyId, query, kind: null });
      if (!result.ok) throw new Error(result.message);
      return result.data;
    },
    enabled: open, placeholderData: keepPreviousData, staleTime: 30_000,
  });
  const needle = search.trim().toLowerCase();
  const whole: Option[] = manager ? [
    { key: keyOf("academy", null), kind: "academy" as const, id: null, label: KIND_LABELS.academy, detail: "Every student" },
    { key: keyOf("staff", null), kind: "staff" as const, id: null, label: "All staff", detail: "Active staff members" },
  ].filter((option) => option.label.toLowerCase().includes(needle)) : [];
  const found: Option[] = (options.data ?? []).map((option) => ({
    key: keyOf(option.kind, option.id), kind: option.kind, id: option.id, label: option.label,
    detail: [KIND_LABELS[option.kind], option.detail].filter(Boolean).join(" · "),
  }));
  const items = [...whole, ...found];
  const selected = value.map(toOption);

  function change(next: Option[]) {
    const added = next.find((option) => !selected.some((entry) => entry.key === option.key));
    // Staff replaces student audiences; a student audience replaces staff.
    const kept = added?.kind === "staff" ? [added] : added ? next.filter((option) => option.kind !== "staff") : next;
    const labels = new Map(value.map((target) => [keyOf(target.kind, target.id), target.label]));
    onChange(kept.map((option) => ({ kind: option.kind, id: option.id, label: labels.get(option.key) ?? option.label })));
    setSearch("");
    if (added) setOpen(false);
  }

  return (
    <Combobox
      multiple autoHighlight disabled={disabled} open={open} onOpenChange={setOpen}
      items={items} value={selected} onValueChange={change}
      inputValue={search} onInputValueChange={setSearch}
      filter={null}
      itemToStringLabel={(option: Option) => option.label}
      isItemEqualToValue={(a: Option, b: Option) => a.key === b.key}
    >
      <ComboboxChips ref={anchor} className="min-h-10 w-full gap-1.5 py-1.5" aria-invalid={invalid || undefined}>
        <ComboboxValue>
          {(values: Option[]) => (
            <>
              {values.map((option) => (
                <ComboboxChip key={option.key} className="h-7 max-w-full text-sm">
                  <span dir="auto" className="truncate">{option.label}</span>
                </ComboboxChip>
              ))}
              <ComboboxChipsInput id={id} aria-label="Audience" placeholder={values.length ? "" : "Add audience"} />
            </>
          )}
        </ComboboxValue>
      </ComboboxChips>
      {/* The composer is a modal dialog, which disables pointer events outside itself. */}
      <ComboboxContent anchor={anchor} className="pointer-events-auto">
        <ComboboxEmpty>{options.isError ? "Couldn’t load options" : options.isPending ? "Loading…" : "No matches"}</ComboboxEmpty>
        <ComboboxList>
          {(option: Option) => (
            <ComboboxItem key={option.key} value={option}>
              <span className="flex min-w-0 flex-1 flex-col">
                <span dir="auto" className="truncate">{option.label}</span>
                {option.detail && <span dir="auto" className="truncate text-xs text-muted-foreground">{option.detail}</span>}
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
