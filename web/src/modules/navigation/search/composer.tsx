import { useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Tick02Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command";
import {
  applyArg, displayValue, isRequired, missingArgs, omit, rankChoices, settleValues, splitValues, visibleArgs,
  type ArgChoice, type ArgValues, type CommandOutcome, type StructuredCommand,
} from "@/lib/commands";
import { Hints } from "./hints";

type Props = {
  command: StructuredCommand;
  initial: ArgValues;
  initialErrors?: Record<string, string>;
  initialFailure?: string;
  onBack: () => void;
  onBusyChange: (busy: boolean) => void;
  onDone: (outcome: Extract<CommandOutcome, { ok: true }>) => void;
  ref?: Ref<{ back: () => void }>;
};

/**
 * Fills a structured command's arguments one at a time. Chosen values stay as chips and can be reopened.
 * Typed arguments use the input alone. Enter and Tab both commit (Tab skips an empty optional argument);
 * Shift+Tab and Backspace on an empty input reopen the previous one, and before the first they cancel.
 */
export function CommandComposer({ command, initial, initialErrors = {}, initialFailure, onBack, onBusyChange, onDone, ref }: Props) {
  const [values, setValues] = useState(() => settleValues(command, initial));
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const [errors, setErrors] = useState(initialErrors);
  const pendingOf = (next: ArgValues, skip: Set<string>) => {
    // In declared order, so an optional argument is offered where it belongs (Tab skips it).
    return visibleArgs(command, next).find(arg => !(arg.name in next) && !skip.has(arg.name))?.name ?? null;
  };
  const [active, setActive] = useState<string | null>(() => Object.keys(initialErrors)[0] ?? pendingOf(settleValues(command, initial), new Set()));
  const [draft, setDraft] = useState(() => {
    const first = Object.keys(initialErrors)[0], arg = command.args.find(item => item.name === first);
    return arg && arg.kind !== "choice" ? displayValue(arg, initial) : "";
  });
  const [highlight, setHighlight] = useState("");
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState(initialFailure ?? null);
  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ back: onBack }));

  const args = visibleArgs(command, values);
  const arg = args.find(item => item.name === active) ?? null;
  const choices = arg?.kind === "choice" ? arg.choices?.(values) : undefined;
  const ranked = choices ? rankChoices(choices, draft) : [];
  // Grouped choices (e.g. /suspend's types, instructors, students) show a few per heading, in rank order of their best match.
  const sections = [...new Set(ranked.map(choice => choice.group ?? ""))]
    .map(group => ({ group, items: ranked.filter(choice => (choice.group ?? "") === group).slice(0, group ? 8 : 50) }));
  const picked = arg?.multiple ? splitValues(values[arg.name]) : [];

  function focus() { requestAnimationFrame(() => inputRef.current?.focus()); }
  function open(name: string | null, next = values) {
    const target = command.args.find(item => item.name === name);
    setActive(name); setDraft(target && target.kind !== "choice" ? displayValue(target, next) : ""); setHighlight(""); focus();
  }
  function store(name: string, value: string | null) {
    const next = settleValues(command, value === null ? omit(values, name) : { ...values, [name]: value });
    setValues(next); setFailure(null); setErrors(current => omit(current, name));
    return next;
  }
  function commit(name: string, value: string) {
    const next = store(name, value);
    const skip = new Set(skipped); skip.delete(name); setSkipped(skip);
    moveTo(pendingOf(next, skip), next);
  }
  /** Opens the next argument; past the last one an instant command runs straight away. */
  function moveTo(name: string | null, next: ArgValues) {
    if (name === null && command.instant) { setActive(null); setDraft(""); void submit(next); return; }
    open(name, next);
  }
  function toggle(name: string, value: string) {
    const next = picked.includes(value) ? picked.filter(item => item !== value) : [...picked, value];
    store(name, next.length ? next.join(",") : null); setDraft(""); focus();
  }
  /** Moves past the active argument: a typed value is applied, an empty optional one is skipped. */
  function advance() {
    if (!arg) { void submit(); return; }
    if (arg.multiple && !draft.trim()) {
      if (picked.length || !isRequired(arg, values)) { const skip = new Set(skipped).add(arg.name); setSkipped(skip); moveTo(pendingOf(values, skip), values); }
      else setErrors(current => ({ ...current, [arg.name]: `Choose ${arg.label.toLowerCase()}.` }));
      return;
    }
    if (arg.kind === "choice" && highlight.startsWith("choice:")) {
      const value = highlight.slice(7);
      if (arg.multiple) toggle(arg.name, value); else commit(arg.name, value);
      return;
    }
    if (!draft.trim()) {
      if (!isRequired(arg, values)) { const skip = new Set(skipped).add(arg.name); setSkipped(skip); moveTo(pendingOf(values, skip), values); }
      return;
    }
    const result = applyArg(arg, draft, values);
    if ("error" in result) setErrors(current => ({ ...current, [arg.name]: result.error }));
    else commit(arg.name, result.value);
  }
  function previous() {
    const position = arg ? args.indexOf(arg) : args.length;
    const before = args[position - 1];
    if (before) open(before.name); else onBack();
  }
  async function submit(current = values) {
    if (running) return;
    const missing = missingArgs(command, current);
    if (missing.length) { setErrors(current => ({ ...current, [missing[0].name]: `Choose ${missing[0].label.toLowerCase()}.` })); open(missing[0].name); return; }
    setRunning(true); onBusyChange(true); setFailure(null);
    let outcome: CommandOutcome;
    try { outcome = await command.run(current); }
    catch { outcome = { ok: false, message: "Something went wrong. Try again." }; }
    setRunning(false); onBusyChange(false);
    if (outcome.ok) { onDone(outcome); return; }
    setFailure(outcome.message);
    const fieldErrors = outcome.fieldErrors ?? {};
    setErrors(fieldErrors);
    const first = command.args.find(item => item.name in fieldErrors);
    if (first) open(first.name);
  }

  function choose(value: string) {
    if (arg?.multiple) toggle(arg.name, value); else if (arg) commit(arg.name, value);
  }
  function keys(event: KeyboardEvent) {
    if (running) { if (event.key !== "Escape") event.preventDefault(); return; }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void submit(); }
    else if (event.key === "Tab" && event.shiftKey) { event.preventDefault(); previous(); }
    else if (event.key === "Tab") { event.preventDefault(); advance(); }
    // Typed arguments have no list to pick from, so Enter commits the input; a multiple choice toggles the highlighted row.
    else if (event.key === "Enter" && (!arg || arg.kind !== "choice")) { event.preventDefault(); advance(); }
    else if (event.key === "Enter" && arg?.multiple && !highlight.startsWith("choice:")) { event.preventDefault(); advance(); }
    else if (event.key === "Backspace" && !draft) { event.preventDefault(); previous(); }
  }

  return <Command shouldFilter={false} label={arg ? arg.label : command.title} value={highlight} onValueChange={setHighlight} onKeyDown={keys} className="rounded-t-none!">
    <div className="flex flex-wrap items-center gap-1 px-3 pb-2" aria-label="Arguments">
      <span className="me-1 font-mono text-xs text-muted-foreground">/{command.name}</span>
      {args.map(item => {
        const value = displayValue(item, values), current = item.name === active;
        return <Button key={item.name} type="button" size="xs" variant={current ? "secondary" : "outline"} disabled={running}
          aria-pressed={current} aria-invalid={item.name in errors || undefined} onClick={() => open(item.name)}
          className={`max-w-56 font-normal ${item.name in errors ? "border-destructive text-destructive" : ""}`}>
          <span className="text-muted-foreground">{item.name}:</span>
          <span dir="auto" className={`truncate ${value ? "" : "text-muted-foreground/70"}`}>{value || (isRequired(item, values) ? "" : "optional")}</span>
        </Button>;
      })}
    </div>
    <CommandInput ref={inputRef} autoFocus aria-label={arg ? arg.label : command.title} placeholder={arg ? arg.label : command.submitLabel}
      value={draft} maxLength={200} disabled={running} onValueChange={value => { setDraft(value); if (arg) setErrors(current => omit(current, arg.name)); }} />
    <CommandList className="max-h-[50dvh]">
      {arg && errors[arg.name] && <p role="alert" className="px-3 py-2 text-sm text-destructive">{errors[arg.name]}</p>}
      {failure && <p role="alert" className="px-3 py-2 text-sm text-destructive">{failure}</p>}
      {arg?.kind === "choice" && (choices === undefined
        ? <p role="status" className="px-3 py-2 text-sm text-muted-foreground">Loading…</p>
        : sections.length ? sections.map(({ group, items }) => <ChoiceGroup key={group} heading={group || arg.label} items={items} picked={arg.multiple ? picked : null} onChoose={choose} />) : <p role="status" className="px-3 py-2 text-sm text-muted-foreground">No matches</p>)}
      {!arg && command.preview?.(values)}
      {!arg && <CommandGroup>
        <CommandItem value="submit" disabled={running} onSelect={() => void submit()} className="min-h-11 cursor-pointer gap-3 px-3 font-medium">
          <span className="min-w-0 flex-1 truncate">{running ? "Working…" : command.submitLabel}</span><CommandShortcut className="tracking-normal">↵</CommandShortcut>
        </CommandItem>
      </CommandGroup>}
    </CommandList>
    <Hints disabled={running} items={[
      { keys: "↵", label: arg ? (arg.multiple ? "Toggle" : "Select") : "Run", onClick: () => arg?.multiple && highlight.startsWith("choice:") ? toggle(arg.name, highlight.slice(7)) : advance() },
      ...(arg ? [{ keys: "Tab", label: "Next", onClick: advance }] : []),
      { keys: "⌫", label: "Previous", onClick: previous },
      { keys: "Esc", label: "Back", onClick: onBack },
    ]} />
  </Command>;
}

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();

/** One heading of choices; `picked` marks the chosen rows of a multiple choice. */
function ChoiceGroup({ heading, items, picked, onChoose }: { heading: string; items: ArgChoice[]; picked: string[] | null; onChoose: (value: string) => void }) {
  return <CommandGroup heading={heading}>
    {items.map(choice => <CommandItem key={choice.value} value={`choice:${choice.value}`} onSelect={() => onChoose(choice.value)}
      aria-checked={picked ? picked.includes(choice.value) : undefined} className="min-h-10 cursor-pointer gap-3 px-3">
      {choice.avatar && <Avatar size="sm" aria-hidden="true" className="after:border-0"><AvatarImage src={choice.avatar.src} alt="" /><AvatarFallback>{initials(choice.label)}</AvatarFallback></Avatar>}
      <span dir="auto" className="min-w-0 flex-1 truncate">{choice.label}</span>
      {choice.detail && <span dir="auto" className="shrink-0 truncate text-xs text-muted-foreground">{choice.detail}</span>}
      {picked?.includes(choice.value) && <HugeiconsIcon icon={Tick02Icon} strokeWidth={1.5} aria-label="Added" className="size-4 shrink-0" />}
    </CommandItem>)}
  </CommandGroup>;
}
