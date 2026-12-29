// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SidePanel, SidePanelSlot } from "./side-panel";

vi.mock("framer-motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("framer-motion")>()),
  useReducedMotion: () => true,
}));

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));

afterEach(cleanup);

function Page() {
  const [a, setA] = useState(false);
  const [b, setB] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setA(true)}>Open A</button>
      <button type="button" onClick={() => setB(true)}>Open B</button>
      <span data-testid="state">{`${a}:${b}`}</span>
      <SidePanel open={a} title="Panel A" onClose={() => setA(false)}>A body</SidePanel>
      <SidePanel open={b} title="Panel B" onClose={() => setB(false)}>B body</SidePanel>
      <SidePanelSlot />
    </div>
  );
}

describe("SidePanel", () => {
  it("replaces the open panel instead of stacking a second one", async () => {
    render(<Page />);
    await act(async () => { fireEvent.click(screen.getByText("Open A")); });
    await waitFor(() => expect(screen.getByRole("complementary", { name: "Panel A" })).toBeTruthy());

    await act(async () => { fireEvent.click(screen.getByText("Open B")); });
    expect(screen.getByTestId("state").textContent).toBe("false:true");
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Panel A" })).toBeNull());
    expect(screen.getByRole("complementary", { name: "Panel B" })).toBeTruthy();
  });

  it("closes the dock when the last panel closes", async () => {
    render(<Page />);
    await act(async () => { fireEvent.click(screen.getByText("Open A")); });
    await waitFor(() => expect(screen.getByRole("complementary", { name: "Panel A" })).toBeTruthy());
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Close Panel A" })); });
    await waitFor(() => expect(screen.queryByRole("complementary")).toBeNull());
  });
});
