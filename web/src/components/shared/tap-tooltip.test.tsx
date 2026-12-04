// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { TapTooltip } from "./tap-tooltip";

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function tap(target: Element, pointerType: string) {
  fireEvent.pointerDown(target, { pointerType });
  fireEvent.click(target);
}

it("toggles on touch taps and stays closed on mouse clicks", () => {
  render(<TooltipProvider><TapTooltip content="Expires on: 12 Nov"><span tabIndex={0}>3 days left</span></TapTooltip></TooltipProvider>);
  const trigger = screen.getByText("3 days left");

  tap(trigger, "mouse");
  expect(screen.queryByRole("tooltip")).toBeNull();

  tap(trigger, "touch");
  expect(screen.getByRole("tooltip").textContent).toBe("Expires on: 12 Nov");

  tap(trigger, "touch");
  expect(screen.queryByRole("tooltip")).toBeNull();
});
