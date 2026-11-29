import { expect, it } from "vitest";
import { matchCommand, parseArgText, resolveArgs, settleValues, type StructuredCommand } from "./commands";

const command: StructuredCommand = {
  id: "c", name: "student create", title: "Add student", submitLabel: "Add", run: async () => ({ ok: true, message: "" }),
  args: [
    { name: "name", label: "Name", kind: "text" },
    { name: "level", label: "Level", kind: "choice", choices: () => [{ value: "l1", label: "Secondary 1" }, { value: "l2", label: "Secondary 2" }] },
    { name: "track", label: "Track", kind: "choice", hidden: values => values.level !== "l2", choices: values => values.level === "l2" ? [{ value: "sci", label: "Science" }] : [] },
  ],
};

it("matches the longest command name and parses quoted and bare values", () => {
  const match = matchCommand('/student create name:"Ahmed Ali" level:Secondary', [command]);
  expect(match?.rest).toBe('name:"Ahmed Ali" level:Secondary');
  expect(parseArgText(match!.rest, command)).toEqual({ name: "Ahmed Ali", level: "Secondary" });
  expect(matchCommand("/student", [command])).toBeNull();
});
it("resolves choices by label and reports arguments it cannot resolve", () => {
  expect(resolveArgs(command, { level: "secondary 2", track: "science" }).values).toEqual({ level: "l2", track: "sci" });
  expect(resolveArgs(command, { level: "Primary" }).errors.level).toMatch(/No level/);
});
it("drops dependent values that no longer apply", () => {
  expect(settleValues(command, { level: "l1", track: "sci" })).toEqual({ level: "l1" });
});
