import type { ReactNode } from "react";
import { searchScore } from "./search";

/** Structured commands for the search menu: named, typed arguments filled one after another. */
export type ArgValues = Record<string, string>;
/** `avatar` shows a person's picture (initials of `label` without one). `group` lists the choice under its own heading (at most a few per heading); ungrouped choices sit under the argument label. */
export type ArgChoice = { value: string; label: string; detail?: string; keywords?: string; group?: string; avatar?: { src?: string } };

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
  /** A choice argument that keeps several values, stored comma-separated; Enter toggles, Tab moves on. */
  multiple?: boolean;
};

export type CommandOutcome =
  /** `go` navigates to `href` at once instead of offering it; `after` runs once the menu closes. */
  | { ok: true; message?: string; href?: string; go?: boolean; after?: () => void; /** Continue with this command, prefilled, instead of closing (/create → /create student). */ next?: StructuredCommand; nextValues?: ArgValues }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export type StructuredCommand = {
  id: string;
  /** What is typed after "/", e.g. "create student". */
  name: string;
  /** Alternative slash names, e.g. ["msg", "dm"] for "message". */
  aliases?: string[];
  title: string;
  keywords?: string;
  submitLabel: string;
  args: CommandArg[];
  run: (values: ArgValues) => Promise<CommandOutcome>;
  /** Opens its own flow instead of filling arguments (e.g. start a session). */
  open?: () => void;
  /** Runs as soon as its last argument is filled, with no confirm step. For commands that only open something. */
  instant?: boolean;
  /** Shown above the confirm row once every argument is filled, e.g. what publishing would release. */
  preview?: (values: ArgValues) => ReactNode;
};

export const splitValues = (value: string | undefined) => value ? value.split(",").filter(Boolean) : [];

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
      const valid = (value: string) => !choices || choices.some(choice => choice.value === value);
      if (arg.multiple && !arg.hidden?.(next)) {
        const kept = splitValues(next[arg.name]).filter(valid);
        if (kept.join(",") !== next[arg.name]) { next = kept.length ? { ...next, [arg.name]: kept.join(",") } : omit(next, arg.name); changed = true; }
        continue;
      }
      if (arg.hidden?.(next) || !valid(next[arg.name])) {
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

/** The command whose name or alias the text starts with ("/student create …"), with the rest of the text. */
export function matchCommand(text: string, commands: StructuredCommand[]) {
  const raw = text.replace(/^\//, "").trimStart();
  const body = raw.toLowerCase();
  const candidates = commands.flatMap(command => [command.name, ...(command.aliases ?? [])].map(trigger => ({ command, trigger })));
  const matched = candidates.sort((a, b) => b.trigger.length - a.trigger.length)
    .find(item => body === item.trigger || body.startsWith(`${item.trigger} `));
  return matched ? { command: matched.command, rest: raw.slice(matched.trigger.length).trim() } : null;
}

/** `name:"Ahmed Ali" phone:010…` → raw values by argument name; unknown names are ignored. */
export function parseArgText(rest: string, command: StructuredCommand) {
  const raw: Record<string, string> = {};
  const names = new Set(command.args.map(arg => arg.name));
  // Text before the first `name:` fills the first argument: `/suspend student Ahmed Ali`.
  const lead = rest.split(/\s(?=[\p{L}_-]+:)/u)[0];
  const first = command.args[0]?.name, leadValue = lead.trim().replace(/^"|"$/g, "");
  if (first && leadValue && !/^[\p{L}_-]+:/u.test(lead)) raw[first] = leadValue;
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
    if (arg.multiple) {
      const picked: string[] = [];
      for (const part of text.split(",").map(item => item.trim()).filter(Boolean)) {
        const result = applyArg({ ...arg, multiple: false }, part, values);
        if ("error" in result) return result;
        if (!picked.includes(result.value)) picked.push(result.value);
      }
      return picked.length ? { value: picked.join(",") } : { error: `Choose ${arg.label.toLowerCase()}.` };
    }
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
  const label = (item: string) => arg.choices?.(values)?.find(choice => choice.value === item)?.label ?? item;
  return arg.multiple ? splitValues(value).map(label).join(", ") : label(value);
}
