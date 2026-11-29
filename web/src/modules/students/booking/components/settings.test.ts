import { expect, it } from "vitest";

import { sameDraft } from "./settings";

const base = { open: true, allowWithoutGroup: false, participationMode: "choice" as const, excludedLevelIds: ["a", "b"], excludedTrackIds: [], excludedGroupIds: [] };

it("treats a reverted draft as unchanged", () => {
  expect(sameDraft({ ...base, excludedLevelIds: ["b", "a"] }, base)).toBe(true);
  expect(sameDraft({ ...base, open: false }, base)).toBe(false);
  expect(sameDraft({ ...base, excludedLevelIds: ["a"] }, base)).toBe(false);
});
