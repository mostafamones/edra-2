import { describe, expect, it } from "vitest";

import { libraryOption, LIBRARY_NAMES, MESSAGE_KINDS, placeholders, renderBody, TEMPLATE_LIBRARY, WORDING_NAMES, wordingFor } from "./library";
import { PARAMETER_NAMES, templateValues } from "./templates";

const bodies = () => MESSAGE_KINDS.flatMap(kind => TEMPLATE_LIBRARY[kind].flatMap(entry => [
  { kind, name: entry.name, names: PARAMETER_NAMES[kind], bodies: [entry.ar, entry.en] },
  ...(entry.arrived ? [{ kind, name: entry.arrived.name, names: [...PARAMETER_NAMES[kind].filter(name => name !== "time"), "arrival_time"], bodies: [entry.arrived.ar, entry.arrived.en] }] : []),
]));

describe("template library", () => {
  it("offers one option per tone for every update type, each with Arabic and English", () => {
    for (const kind of MESSAGE_KINDS) {
      const options = TEMPLATE_LIBRARY[kind];
      expect(options).toHaveLength(WORDING_NAMES.length);
      for (const entry of options) expect(entry.name).toMatch(/^[a-z0-9_]{1,512}$/);
    }
    expect(LIBRARY_NAMES.size).toBe(MESSAGE_KINDS.length * WORDING_NAMES.length + 2 * WORDING_NAMES.length);
  });

  it("gives Present and Late, and only them, a check-in version", () => {
    for (const kind of MESSAGE_KINDS) for (const entry of TEMPLATE_LIBRARY[kind]) {
      expect(Boolean(entry.arrived), entry.name).toBe(kind === "present" || kind === "late");
    }
  });

  it("follows Meta template rules: exactly the named parameters, none at the edges or adjacent", () => {
    for (const entry of bodies()) for (const body of entry.bodies) {
      expect([...placeholders(body)].sort(), `${entry.name}: ${body}`).toEqual([...entry.names].sort());
      for (const name of placeholders(body)) expect(name, entry.name).toMatch(/^[a-z_]+$/);
      expect(/^[\s\p{P}]*\{\{/u.test(body), entry.name).toBe(false);
      // Punctuation alone after the last parameter still counts as ending with it (Meta subcode 2388299).
      expect(/\}\}[\s\p{P}]*$/u.test(body), entry.name).toBe(false);
      expect(/\}\}\s*\{\{/.test(body), entry.name).toBe(false);
      expect(body.length).toBeLessThanOrEqual(900);
    }
  });

  it("renders Direct Send text, uses the check-in version with an arrival time, and falls back to the first option", () => {
    const content = { academy: "Nile Academy", student: "Sara", title: "Physics", date: "2026-11-01T08:00:00Z" };
    const text = renderBody(libraryOption("absence", 1).en, templateValues("absence", content));
    expect(text).toContain("Sara");
    expect(text).toContain("10:00 AM");
    expect(text).not.toContain("2026");
    expect(text).not.toMatch(/\{\{/);
    const scanned = templateValues("present", { ...content, checkedInAt: "2026-11-01T08:07:00Z" });
    expect(wordingFor(libraryOption("present", 1), scanned).name).toBe("edra_present_1_arrived");
    expect(renderBody(wordingFor(libraryOption("present", 1), scanned).en, scanned)).toContain("10:07 AM");
    expect(wordingFor(libraryOption("present", 1), templateValues("present", content)).name).toBe("edra_present_1");
    expect(libraryOption("absence", 42).option).toBe(1);
  });
});
