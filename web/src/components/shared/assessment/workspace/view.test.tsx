// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StudentsFact, WorkspaceView } from "./view";
import { OverviewContent } from "./overview";

vi.mock("@/modules/navigation", () => ({ useCanonicalHref: () => (path: string) => path }));
const open = vi.hoisted(() => vi.fn());
vi.mock("@/components/shared/sheet-stack", () => ({ useOpenSheet: () => open }));
afterEach(cleanup);

it("opens the assessment sheet without mounting a roster on the page", () => {
  render(
    <WorkspaceView noun="exam" route="exams" id="1" title="Algorithms" description="Read carefully"
      badge="Closed" meta={openStudents => <StudentsFact onClick={openStudents}>12 eligible</StudentsFact>} yearOpen={false} archived={false} canEdit={false} ready setup={null}
      overview={layout => (
        <OverviewContent layout={layout} parts={[]} ready loaded
          stats={[{ label: "Students", value: "12", sub: null }]}>{null}</OverviewContent>
      )}
      labels="Labels" mark={false} />
  );
  expect(screen.getByRole("heading", { name: "Algorithms" })).toBeTruthy();
  expect(screen.getByText("Read-only")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByText(/Created /)).toBeNull();
  expect(screen.getByRole("button", { name: "Students" }).parentElement?.textContent).toContain("12 eligible");
  fireEvent.click(screen.getByRole("button", { name: "Students" }));
  expect(open).toHaveBeenCalledWith({ kind: "assessment", type: "exam", id: "1", tab: "students" });
});
