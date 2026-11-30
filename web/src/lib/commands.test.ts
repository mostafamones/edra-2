import { expect, it } from "vitest";
import { matchCommand, parseArgText, resolveArgs, settleValues, type StructuredCommand } from "./commands";

const command: StructuredCommand = {
  id: "c", name: "create student", title: "Add student", submitLabel: "Add", run: async () => ({ ok: true, message: "" }),
  args: [
    { name: "name", label: "Name", kind: "text" },
    { name: "level", label: "Level", kind: "choice", choices: () => [{ value: "l1", label: "Secondary 1" }, { value: "l2", label: "Secondary 2" }] },
    { name: "track", label: "Track", kind: "choice", hidden: values => values.level !== "l2", choices: values => values.level === "l2" ? [{ value: "sci", label: "Science" }] : [] },
  ],
};

it("matches the longest command name and parses quoted and bare values", () => {
  const match = matchCommand('/create student name:"Ahmed Ali" level:Secondary', [command]);
  expect(match?.rest).toBe('name:"Ahmed Ali" level:Secondary');
  expect(parseArgText(match!.rest, command)).toEqual({ name: "Ahmed Ali", level: "Secondary" });
  expect(matchCommand("/create", [command])).toBeNull();
});
it("resolves choices by label and reports arguments it cannot resolve", () => {
  expect(resolveArgs(command, { level: "secondary 2", track: "science" }).values).toEqual({ level: "l2", track: "sci" });
  expect(resolveArgs(command, { level: "Primary" }).errors.level).toMatch(/No level/);
});
it("drops dependent values that no longer apply", () => {
  expect(settleValues(command, { level: "l1", track: "sci" })).toEqual({ level: "l1" });
});
it("keeps several values for a multiple choice and drops ones that left", () => {
  const people: StructuredCommand = { ...command, args: [{ name: "people", label: "People", kind: "choice", multiple: true,
    choices: () => [{ value: "a", label: "Amal" }, { value: "b", label: "Badr" }] }] };
  expect(resolveArgs(people, { people: "amal, badr, amal" }).values).toEqual({ people: "a,b" });
  expect(settleValues(people, { people: "a,z" })).toEqual({ people: "a" });
  expect(settleValues(people, { people: "z" })).toEqual({});
});
it("fills the first argument from text before any named value", () => {
  expect(parseArgText('Ahmed Ali level:"Secondary 2"', command)).toEqual({ name: "Ahmed Ali", level: "Secondary 2" });
  expect(parseArgText('"Ahmed Ali"', command)).toEqual({ name: "Ahmed Ali" });
  expect(parseArgText("level:x", command)).toEqual({ level: "x" });
});
