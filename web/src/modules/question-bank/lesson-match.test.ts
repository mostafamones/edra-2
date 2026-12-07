import { expect, it } from "vitest";
import type { BankLesson } from "./bank-contract";
import { suggestLesson } from "./lesson-match";

const lesson = (id: string, title: string, labels: string[] = []): BankLesson => ({ id, title, labels, state: "draft" });

it("uses unique titles or bounded label matches and refuses ambiguous or overly broad links", () => {
  const queues = lesson("queues", "Data structures 2", ["Stacks and queues"]);
  const stacks = lesson("stacks", "Stacks");
  expect(suggestLesson("Stacks & queues", [stacks, queues])?.id).toBe("queues");
  expect(suggestLesson("stacks", [stacks, queues])?.id).toBe("stacks");
  expect(suggestLesson("Stacks and queues", [queues, lesson("duplicate", "Practice", ["Stacks and queues"])] )).toBeUndefined();
  expect(suggestLesson("Queues", [queues])).toBeUndefined();
  expect(suggestLesson(null, [stacks])).toBeUndefined();
});
