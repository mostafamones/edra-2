import { searchScore } from "./search";

/** Structured commands for the search menu: named, typed arguments filled one after another. */
export type ArgValues = Record<string, string>;
export type ArgChoice = { value: string; label: string; detail?: string; keywords?: string };

export type CommandArg = {
  name: string;
  label: string;
  kind: "text" | "phone" | "choice";
  /** Required unless false; a function decides from the other values (e.g. track only when the level has tracks). */
  required?: boolean | ((values: ArgValues) => boolean);
  /** Hidden arguments are skipped and cleared. */
  hidden?: (values: ArgValues) => boolean;
  /** Choices offered for the current values; `undefined` while they load. */
  choices?: (values: ArgValues) => ArgChoice[] | undefined;
  /** Returns the stored value, or an error message, for typed (text/phone) input. */
  parse?: (raw: string, values: ArgValues) => { value: string } | { error: string };
  /** How a stored value reads in the argument chip. */
  display?: (value: string, values: ArgValues) => string;
};

export type CommandOutcome =
  | { ok: true; message: string; href?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export type StructuredCommand = {
  id: string;
  /** What is typed after "/", e.g. "student create". */
  name: string;
  title: string;
  keywords?: string;
  submitLabel: string;
  args: CommandArg[];
  run: (values: ArgValues) => Promise<CommandOutcome>;
};

export function omit(values: Record<string, string>, name: string) {
  const next = { ...values }; delete next[name]; return next;
}

export const isRequired = (arg: CommandArg, values: ArgValues) =>
  typeof arg.required === "function" ? arg.required(values) : arg.required !== false;
export const visibleArgs = (command: StructuredCommand, values: ArgValues) => command.args.filter(arg => !arg.hidden?.(values));

/** Drops values that are hidden or no longer among their argument's choices, e.g. a track after the level changed. */
export function settleValues(command: StructuredCommand, values: ArgValues): ArgValues {
  let next = { ...values };
  for (let pass = 0; pass < command.args.length; pass++) {
    let changed = false;
    for (const arg of command.args) {
      if (!(arg.name in next)) continue;
      const choices = arg.choices?.(next);
      if (arg.hidden?.(next) || (choices && !choices.some(choice => choice.value === next[arg.name]))) {
        next = omit(next, arg.name); changed = true;
      }
    }
    if (!changed) break;
  }
  return next;
}

export function missingArgs(command: StructuredCommand, values: ArgValues) {
  return visibleArgs(command, values).filter(arg => isRequired(arg, values) && !(arg.name in values));
}

export function rankChoices(choices: ArgChoice[], query: string) {
  if (!query.trim()) return choices;
  const score = (choice: ArgChoice) => searchScore(choice.label, query) ?? searchScore(`${choice.label} ${choice.detail ?? ""} ${choice.keywords ?? ""}`, query);
  return choices.map(choice => ({ choice, score: score(choice) })).filter(item => item.score !== null)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).map(item => item.choice);
}

/** The command whose name the text starts with ("/student create …"), with the rest of the text. */
export function matchCommand(text: string, commands: StructuredCommand[]) {
  const body = text.replace(/^\//, "").trimStart().toLowerCase();
  const command = [...commands].sort((a, b) => b.name.length - a.name.length)
    .find(item => body === item.name || body.startsWith(`${item.name} `));
  return command ? { command, rest: text.replace(/^\//, "").trimStart().slice(command.name.length).trim() } : null;
}

/** `name:"Ahmed Ali" phone:010…` → raw values by argument name; unknown names are ignored. */
export function parseArgText(rest: string, command: StructuredCommand) {
  const raw: Record<string, string> = {};
  const names = new Set(command.args.map(arg => arg.name));
  for (const match of rest.matchAll(/([\p{L}_-]+):(?:"([^"]*)"?|(\S*))/gu)) {
    const name = match[1].toLowerCase();
    if (names.has(name)) raw[name] = (match[2] ?? match[3] ?? "").trim();
  }
  return raw;
}

/** Applies typed raw values in argument order, resolving choices by label; returns values and per-argument errors. */
export function resolveArgs(command: StructuredCommand, raw: Record<string, string>, initial: ArgValues = {}) {
  let values = { ...initial };
  const errors: Record<string, string> = {};
  for (const arg of command.args) {
    const text = raw[arg.name];
    if (text === undefined || text === "" || arg.hidden?.(values)) continue;
    const result = applyArg(arg, text, values);
    if ("error" in result) errors[arg.name] = result.error;
    else values = settleValues(command, { ...values, [arg.name]: result.value });
  }
  return { values, errors };
}

export function applyArg(arg: CommandArg, text: string, values: ArgValues): { value: string } | { error: string } {
  if (arg.kind === "choice") {
    const choices = arg.choices?.(values);
    if (!choices) return { error: `${arg.label} options are still loading.` };
    const exact = choices.find(choice => choice.value === text || choice.label.toLowerCase() === text.trim().toLowerCase());
    const best = exact ?? rankChoices(choices, text)[0];
    return best ? { value: best.value } : { error: `No ${arg.label.toLowerCase()} matches “${text}”.` };
  }
  return arg.parse ? arg.parse(text, values) : { value: text.trim() };
}

export function displayValue(arg: CommandArg, values: ArgValues) {
  const value = values[arg.name];
  if (value === undefined) return "";
  if (arg.display) return arg.display(value, values);
  return arg.choices?.(values)?.find(choice => choice.value === value)?.label ?? value;
}
