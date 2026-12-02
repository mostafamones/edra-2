// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useCalendarOptions } from "./use-options";

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });
it("restores options after remount and isolates accounts and academies", () => {
  const first = renderHook(() => useCalendarOptions("user", "academy"));
  act(() => first.result.current.update(() => ({ view: "week", hour24: true, hidden: ["exam"], level: "grade", track: "track", group: "group" })));
  const saved = first.result.current.options;
  first.unmount();
  expect(renderHook(() => useCalendarOptions("user", "academy")).result.current.options).toEqual(saved);
  expect(renderHook(() => useCalendarOptions("other", "academy")).result.current.options.view).toBe("month");
  expect(renderHook(() => useCalendarOptions("user", "other")).result.current.options.view).toBe("month");
});
it("ignores malformed stored values", () => {
  localStorage.setItem("edra:calendar-options:v1:user:academy", '{"view":"invalid","hidden":["quiz","exam","unknown"],"hour24":"yes"}');
  // A saved quiz choice becomes exam, without duplicating an existing exam choice.
  expect(renderHook(() => useCalendarOptions("user", "academy")).result.current.options).toMatchObject({ view: "month", hidden: ["exam"], hour24: false });
});
it("keeps choices when storage is blocked", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  const { result } = renderHook(() => useCalendarOptions("blocked", "academy"));
  act(() => result.current.update(current => ({ ...current, view: "agenda" })));
  expect(result.current.options.view).toBe("agenda");
  expect(renderHook(() => useCalendarOptions("blocked", "academy")).result.current.options.view).toBe("agenda");
});
