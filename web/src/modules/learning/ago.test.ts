import { expect, it } from "vitest";
import { timeAgo } from "./ago";

it("uses the largest whole lesson in either direction", () => {
  const now = new Date("2030-01-10T12:00:00Z");
  expect(timeAgo("2030-01-10T11:59:30Z", now)).toBe("now");
  expect(timeAgo("2030-01-10T11:15:00Z", now)).toBe("45 minutes ago");
  expect(timeAgo("2030-01-09T10:00:00Z", now)).toBe("yesterday");
  expect(timeAgo("2030-01-07T12:00:00Z", now)).toBe("3 days ago");
  expect(timeAgo("2029-12-20T12:00:00Z", now)).toBe("3 weeks ago");
  expect(timeAgo("2030-01-10T15:00:00Z", now)).toBe("in 3 hours");
  expect(timeAgo("2030-03-15T12:00:00Z", now)).toBe("in 2 months");
});
