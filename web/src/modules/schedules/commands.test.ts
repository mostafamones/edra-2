import { expect, it } from "vitest";
import { parseDateInput } from "./commands";

it("reads typed dates day first, as ISO, or by name", () => {
  const today = "2026-11-29";
  expect(parseDateInput("today", today)).toBe("2026-11-29");
  expect(parseDateInput("tomorrow", today)).toBe("2026-11-30");
  expect(parseDateInput("5/12", today)).toBe("2026-12-05");
  expect(parseDateInput("5-1-2027", today)).toBe("2027-01-05");
  expect(parseDateInput("2026-12-05", today)).toBe("2026-12-05");
  expect(parseDateInput("30/2", today)).toBeNull();
  expect(parseDateInput("soon", today)).toBeNull();
});
