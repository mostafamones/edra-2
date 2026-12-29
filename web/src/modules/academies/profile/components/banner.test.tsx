// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { BannerPicker, type BannerValue } from "./banner";

afterEach(cleanup);

function open(value: BannerValue, onChange = vi.fn()) {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  render(<TooltipProvider><BannerPicker value={value} onChange={onChange} disabled={false}
    preview={draft => <p data-testid="preview">{draft.artwork} {draft.color ?? "own"}</p>} /></TooltipProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Change banner" }));
  return { onChange, dialog: screen.getByRole("dialog", { name: "Banner" }) };
}

// Opening the picker renders the full artwork catalog in jsdom; allow headroom on busy CI runners.
const pickerTimeout = 15_000;

it("previews the draft and hands it to the form only on Done", () => {
  const { onChange, dialog } = open({ artwork: "physics/atom", color: null });
  fireEvent.click(within(dialog).getByRole("radio", { name: "Circular motion" }));
  fireEvent.click(within(dialog).getByRole("radio", { name: "Blue" }));
  expect(within(dialog).getByTestId("preview").textContent).toBe("physics/orbit #2f6fe0");
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
  expect(onChange).toHaveBeenCalledWith({ artwork: "physics/orbit", color: "#2f6fe0" });
}, pickerTimeout);

it("drops the draft on Cancel and resets to the artwork's own color", () => {
  const { onChange, dialog } = open({ artwork: "physics/atom", color: "#2f6fe0" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Reset color" }));
  expect(within(dialog).getByTestId("preview").textContent).toBe("physics/atom own");
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(onChange).not.toHaveBeenCalled();
  // Reopening starts from the form's value again.
  fireEvent.click(screen.getByRole("button", { name: "Change banner" }));
  expect(within(screen.getByRole("dialog")).getByTestId("preview").textContent).toBe("physics/atom #2f6fe0");
}, pickerTimeout);

it("filters by subject", () => {
  const { dialog } = open({ artwork: "physics/atom", color: null });
  fireEvent.click(within(within(dialog).getByRole("radiogroup", { name: "Subject" })).getByRole("radio", { name: "Coding" }));
  const grid = dialog.querySelector<HTMLElement>("[data-banner-grid]")!;
  expect(within(grid).queryByRole("radio", { name: "Atom" })).toBeNull();
  expect(within(grid).getAllByRole("radio").length).toBeGreaterThan(5);
}, pickerTimeout);
