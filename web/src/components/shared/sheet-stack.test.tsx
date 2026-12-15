// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { SheetName, SheetStackProvider, useOpenSheet, type SheetLayer } from "./sheet-stack";
import { TabbedSheet, TabbedSheetPanel } from "./tabbed-sheet";

const route = vi.hoisted(() => ({ pathname: "/app/students" }));
vi.mock("@/lib/navigation", () => ({ usePathname: () => route.pathname, useRouter: () => ({ push: vi.fn() }) }));
// Route guarding is covered with a real router in sheet-stack.router.test.tsx.
vi.mock("@tanstack/react-router", () => ({ useBlocker: () => ({ status: "idle" }) }));

beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); route.pathname = "/app/students"; });

const TABS = [{ value: "overview" as const, label: "Overview" }, { value: "notes" as const, label: "Notes" }];

/** A stand-in entity sheet: two tabs, a draft input and a reference that opens another layer. */
function Layer({ layer, close }: { layer: SheetLayer; close: () => void }) {
  const open = useOpenSheet()!;
  const [tab, setTab] = useState<"overview" | "notes">("overview");
  const name = layer.kind === "student" ? `Student ${layer.recordId}` : "Lesson";
  return (
    <TabbedSheet title={name} tabs={TABS} tab={tab} onTabChange={setTab} opener={layer.opener} onOpenChange={next => { if (!next) close(); }}>
      <TabbedSheetPanel value="overview"><button type="button" onClick={() => open({ kind: "lesson", lessonId: "l1" })}>Open lesson</button></TabbedSheetPanel>
      <TabbedSheetPanel value="notes" keepMounted>
        <input aria-label="Draft" />
        <button type="button" onClick={() => open({ kind: "lesson", lessonId: "l1" })}>Open lesson from notes</button>
      </TabbedSheetPanel>
    </TabbedSheet>
  );
}

function App() {
  return (
    <SheetStackProvider render={(layer, close) => <Layer layer={layer} close={close} />}>
      <SheetName request={{ kind: "student", recordId: "r1" }}>Nour</SheetName>
    </SheetStackProvider>
  );
}

describe("SheetStackProvider", () => {
  it("stacks sheets and closing the top one returns to the previous sheet's tab, draft and focus", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Nour" }));
    const student = await screen.findByRole("dialog", { name: "Student r1" });
    fireEvent.mouseDown(within(student).getByRole("tab", { name: "Notes" }), { button: 0, ctrlKey: false });
    fireEvent.change(within(student).getByRole("textbox", { name: "Draft" }), { target: { value: "unsaved note" } });
    const opener = within(student).getByRole("button", { name: "Open lesson from notes" });
    opener.focus();
    fireEvent.click(opener);
    expect(await screen.findByRole("dialog", { name: "Lesson" })).toBeTruthy();

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Lesson" })).toBeNull());
    const back = screen.getByRole("dialog", { name: "Student r1" });
    expect(within(back).getByRole("tab", { name: "Notes" }).getAttribute("aria-selected")).toBe("true");
    expect((within(back).getByRole("textbox", { name: "Draft" }) as HTMLInputElement).value).toBe("unsaved note");
    await waitFor(() => expect(document.activeElement).toBe(within(back).getByRole("button", { name: "Open lesson from notes" })));
  });

  it("returns focus to a student name even when a pointer click did not focus the opener", async () => {
    render(<App />);
    const name = screen.getByRole("button", { name: "Nour" });
    fireEvent.click(name);
    const sheet = await screen.findByRole("dialog", { name: "Student r1" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(document.activeElement).toBe(name));
  });

  it("drops every layer when the page changes", async () => {
    const view = render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Nour" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Student r1" })).getByRole("button", { name: "Open lesson" }));
    expect(await screen.findByRole("dialog", { name: "Lesson" })).toBeTruthy();
    route.pathname = "/app/content/l1";
    act(() => view.rerender(<App />));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("leaves names as plain text where the portal has no sheets", () => {
    render(<SheetName request={{ kind: "student", recordId: "r1" }}>Nour</SheetName>);
    expect(screen.queryByRole("button", { name: "Nour" })).toBeNull();
    expect(screen.getByText("Nour")).toBeTruthy();
  });
});

describe("TabbedSheet opened from code", () => {
  /** Like the student directory: a focusable row opens a sheet held in page state, with no dialog trigger or opener. */
  function Directory() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <table><tbody><tr tabIndex={0} aria-label="Row Nour" onKeyDown={event => { if (event.key === "Enter") setOpen(true); }}><td>Nour</td></tr></tbody></table>
        <TabbedSheet title="Student Nour" tabs={TABS} tab="overview" onTabChange={() => {}} open={open} onOpenChange={setOpen}>
          <TabbedSheetPanel value="overview">Overview</TabbedSheetPanel>
        </TabbedSheet>
      </>
    );
  }

  it("returns focus to the element that was focused when it opened", async () => {
    render(<Directory />);
    const row = screen.getByRole("row", { name: "Row Nour" });
    row.focus();
    fireEvent.keyDown(row, { key: "Enter" });
    const sheet = await screen.findByRole("dialog", { name: "Student Nour" });
    await waitFor(() => expect(sheet.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Student Nour" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(row));
  });
});
