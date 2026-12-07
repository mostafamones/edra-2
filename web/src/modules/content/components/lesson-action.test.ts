import { expect, it, vi } from "vitest";
vi.mock("../actions", () => ({}));
import { lessonAction } from "./lesson-action";

const draft = { published_revision: 0 }, live = { published_revision: 2 };

it("saves a version until first publication, then publishes or submits edits", () => {
  expect(lessonAction(draft, { editable: true, manager: true, changed: true })).toBe("version");
  expect(lessonAction(live, { editable: true, manager: true, changed: true })).toBe("publish");
  expect(lessonAction(live, { editable: true, manager: false, changed: true })).toBe("submit");
  expect(lessonAction(live, { editable: true, manager: true, changed: false })).toBeNull();
  expect(lessonAction(draft, { editable: false, manager: true, changed: true })).toBeNull();
});
