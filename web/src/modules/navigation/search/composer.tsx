import { useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command";
import {
  applyArg, displayValue, isRequired, missingArgs, omit, rankChoices, settleValues, visibleArgs,
  type ArgValues, type CommandOutcome, type StructuredCommand,
} from "@/lib/commands";

type Props = {
  command: StructuredCommand;
  initial: ArgValues;
  initialErrors?: Record<string, string>;
  onBack: () => void;
  onBusyChange: (busy: boolean) => void;
  onDone: (outcome: Extract<CommandOutcome, { ok: true }>) => void;
  ref?: Ref<{ back: () => void }>;
};

/**
 * Fills a structured command's arguments one at a time. Chosen values stay as chips and can be reopened.
 * Enter picks, Tab advances (or skips an optional argument), Shift+Tab and Backspace on an empty input reopen the previous one.
 */
export function CommandComposer({ command, initial, initialErrors = {}, onBack, onBusyChange, onDone, ref }: Props) {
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
    return arg ? displayValue(arg, initial) : "";
  });
  const [highlight, setHighlight] = useState("");
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ back: onBack }));

  const args = visibleArgs(command, values);
  const arg = args.find(item => item.name === active) ?? null;
  const choices = arg?.kind === "choice" ? arg.choices?.(values) : undefined;
  const ranked = choices ? rankChoices(choices, draft).slice(0, 50) : [];
  const missing = missingArgs(command, values);

  function focus() { requestAnimationFrame(() => inputRef.current?.focus()); }
  function open(name: string | null, next = values) {
    const target = command.args.find(item => item.name === name);
    setActive(name); setDraft(target ? displayValue(target, next) : ""); setHighlight(""); focus();
  }
  function commit(name: string, value: string) {
    const next = settleValues(command, { ...values, [name]: value });
    const skip = new Set(skipped); skip.delete(name);
    setValues(next); setSkipped(skip); setFailure(null);
    setErrors(current => omit(current, name));
    setActive(pendingOf(next, skip)); setDraft(""); setHighlight(""); focus();
  }
  function applyDraft() {
    if (!arg) return;
    if (!draft.trim()) {
      if (!isRequired(arg, values)) { const skip = new Set(skipped).add(arg.name); setSkipped(skip); setDraft(""); setActive(pendingOf(values, skip)); }
      return;
    }
    const result = applyArg(arg, draft, values);
    if ("error" in result) setErrors(current => ({ ...current, [arg.name]: result.error }));
    else commit(arg.name, result.value);
  }
  function previous() {
    const position = arg ? args.indexOf(arg) : args.length;
    const before = args[position - 1];
    if (before) open(before.name);
  }
  async function submit() {
    if (running) return;
    if (missing.length) { setErrors(current => ({ ...current, [missing[0].name]: `Choose ${missing[0].label.toLowerCase()}.` })); open(missing[0].name); return; }
    setRunning(true); onBusyChange(true); setFailure(null);
    let outcome: CommandOutcome;
    try { outcome = await command.run(values); }
    catch { outcome = { ok: false, message: "Something went wrong. Try again." }; }
    setRunning(false); onBusyChange(false);
    if (outcome.ok) { onDone(outcome); return; }
    setFailure(outcome.message);
    const fieldErrors = outcome.fieldErrors ?? {};
    setErrors(fieldErrors);
    const first = command.args.find(item => item.name in fieldErrors);
    if (first) open(first.name);
  }

  function keys(event: KeyboardEvent) {
    if (running) { if (event.key !== "Escape") event.preventDefault(); return; }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void submit(); }
    else if (event.key === "Tab" && event.shiftKey) { event.preventDefault(); previous(); }
    else if (event.key === "Tab") {
      event.preventDefault();
      if (arg?.kind === "choice" && highlight.startsWith("choice:")) commit(arg.name, highlight.slice(7));
      else applyDraft();
    } else if (event.key === "Backspace" && !draft) { event.preventDefault(); previous(); }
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
        : <CommandGroup heading={arg.label}>
          {ranked.map(choice => <CommandItem key={choice.value} value={`choice:${choice.value}`} onSelect={() => commit(arg.name, choice.value)} className="min-h-10 cursor-pointer gap-3 px-3">
            <span dir="auto" className="min-w-0 flex-1 truncate">{choice.label}</span>
            {choice.detail && <span dir="auto" className="shrink-0 truncate text-xs text-muted-foreground">{choice.detail}</span>}
          </CommandItem>)}
          {!ranked.length && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">No matches</p>}
        </CommandGroup>)}
      {arg && arg.kind !== "choice" && draft.trim() && <CommandGroup heading={arg.label}>
        <CommandItem value="typed" onSelect={applyDraft} className="min-h-10 cursor-pointer gap-3 px-3"><span dir="auto" className="min-w-0 flex-1 truncate">{draft.trim()}</span><CommandShortcut className="tracking-normal">↵</CommandShortcut></CommandItem>
      </CommandGroup>}
      {arg && !isRequired(arg, values) && !draft.trim() && arg.kind !== "choice" && <CommandItem value="skip" onSelect={applyDraft} className="min-h-10 cursor-pointer px-3 text-muted-foreground">Skip</CommandItem>}
      {(!arg || missing.length === 0) && <CommandGroup>
        <CommandItem value="submit" disabled={running} onSelect={() => void submit()} className="min-h-11 cursor-pointer gap-3 px-3 font-medium">
          <span className="min-w-0 flex-1 truncate">{running ? "Working…" : command.submitLabel}</span><CommandShortcut className="tracking-normal">{arg ? "⌘↵" : "↵"}</CommandShortcut>
        </CommandItem>
      </CommandGroup>}
    </CommandList>
    <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 border-t px-3 py-2 text-xs text-muted-foreground">
      <span><Kbd>↵</Kbd> Select</span><span><Kbd>Tab</Kbd> Next</span><span><Kbd>⌫</Kbd> Previous</span><span><Kbd>Esc</Kbd> Back</span>
    </div>
  </Command>;
}
