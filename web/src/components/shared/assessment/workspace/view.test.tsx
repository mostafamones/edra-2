// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { WorkspaceView } from "./view";
import { OverviewContent } from "./overview";

vi.mock("@/modules/navigation", () => ({ useCanonicalHref: () => (path: string) => path }));
afterEach(cleanup);

it("keeps the roster mounted and moves focus from the student count to the filtered roster", () => {
  render(
    <WorkspaceView noun="exam" route="exams" id="1" title="Algorithms" description="Read carefully"
      badge="Closed" meta="30 min" yearOpen={false} archived={false} canEdit={false} ready setup={null}
      overview={layout => (
        <OverviewContent layout={layout} parts={[]} ready students={[]} maxScore="10"
          stats={[{ label: "Students", value: "12", sub: null }]}>{null}</OverviewContent>
      )}
      students={<input aria-label="Search roster" />} />
  );
  expect(screen.getByRole("heading", { name: "Algorithms" })).toBeTruthy();
  expect(screen.getByText("Read-only")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
  const roster = screen.getByRole("region", { name: "Students" });
  roster.scrollIntoView = vi.fn();
  const search = screen.getByRole("textbox") as HTMLInputElement;
  fireEvent.change(search, { target: { value: "Sam" } });
  fireEvent.click(screen.getByRole("button", { name: /Students/ }));
  expect(document.activeElement).toBe(roster);
  expect(roster.scrollIntoView).toHaveBeenCalledOnce();
  expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("Sam");
});
