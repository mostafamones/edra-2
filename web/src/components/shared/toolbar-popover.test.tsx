// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FilterIcon, LabelIcon } from "@hugeicons/core-free-icons";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ToolbarPopover } from "./toolbar-popover";

afterEach(cleanup);

it("switches panels in one open popover and closes from the open panel's button", () => {
  render(<TooltipProvider><ToolbarPopover panels={[
    { key: "filters", label: "Filters", icon: FilterIcon, content: <p>Filter panel</p> },
    { key: "labels", label: "Labels", icon: LabelIcon, autoFocus: "input", content: <input aria-label="New label" /> },
  ]} /></TooltipProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  expect(screen.getByRole("dialog", { name: "Filters" }).textContent).toContain("Filter panel");
  fireEvent.pointerDown(screen.getByRole("button", { name: "Labels" }));
  fireEvent.click(screen.getByRole("button", { name: "Labels" }));
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(screen.getByRole("dialog", { name: "Labels" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Labels" }).getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Labels" }));
  expect(screen.getByRole("button", { name: "Labels" }).getAttribute("aria-expanded")).toBe("false");
});
