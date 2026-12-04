// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ViewSettings } from "./view-settings";
import { UNIT_STATUSES, type UnitStatus } from "../started";

vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PopoverContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

afterEach(cleanup);

it("isolates a status on double click and restores the prior selection on one click", () => {
  function Example() {
    const [statuses, setStatuses] = useState<UnitStatus[]>(["active", "expired"]);
    return (
      <TooltipProvider>
        <ViewSettings statuses={statuses} group="none" onStatusesChange={setStatuses} onGroupChange={() => {}} />
      </TooltipProvider>
    );
  }
  render(<Example />);
  const completed = screen.getByRole("button", { name: "completed" });
  fireEvent.click(completed, { detail: 1 });
  fireEvent.click(completed, { detail: 2 });
  fireEvent.doubleClick(completed);
  expect(completed.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "active" }).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(completed, { detail: 1 });
  expect(completed.getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByRole("button", { name: "active" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "expired" }).getAttribute("aria-pressed")).toBe("true");
});

it("resets group and status filters back to defaults", () => {
  function Example() {
    const [statuses, setStatuses] = useState<UnitStatus[]>(["active"]);
    const [group, setGroup] = useState<"none" | "academy" | "status">("academy");
    return (
      <TooltipProvider>
        <ViewSettings statuses={statuses} group={group} onStatusesChange={setStatuses} onGroupChange={setGroup} onReset={() => { setStatuses([...UNIT_STATUSES]); setGroup("none"); }} />
      </TooltipProvider>
    );
  }
  render(<Example />);
  fireEvent.click(screen.getByRole("button", { name: "Reset" }));
  expect(screen.getByRole("button", { name: "expired" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
});
