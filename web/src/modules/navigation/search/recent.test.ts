// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { byUsage, readUsage, rememberUse } from "./recent";

describe("command usage", () => {
  beforeEach(() => localStorage.clear());
  const items = [{ href: "/a" }, { href: "/b" }, { href: "/c" }];

  it("keeps catalog order when nothing was used", () => {
    expect(byUsage(items, {}).map(item => item.href)).toEqual(["/a", "/b", "/c"]);
  });

  it("puts the most used first and lets old habits fade", () => {
    const now = Date.now(), monthAgo = now - 30 * 24 * 60 * 60 * 1000;
    for (let i = 0; i < 5; i++) rememberUse("u:staff:x", "/b", monthAgo);
    rememberUse("u:staff:x", "/c", now);
    expect(byUsage(items, readUsage("u:staff:x"), now).map(item => item.href)).toEqual(["/c", "/b", "/a"]);
    rememberUse("u:staff:x", "/b", now);
    expect(byUsage(items, readUsage("u:staff:x"), now)[0].href).toBe("/b");
  });

  it("is scoped per account and academy", () => {
    rememberUse("u:staff:x", "/c");
    expect(readUsage("v:staff:x")).toEqual({});
  });
});
