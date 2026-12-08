// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Exam } from "../../types";
import { AvailabilityDialog } from "./availability";

const mocks = vi.hoisted(() => ({ setAvailability: vi.fn() }));
vi.mock("../../actions", () => ({ setExamAvailability: mocks.setAvailability }));
vi.mock("@/modules/auth", () => ({ useAcademyScope: () => () => true }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} }); mocks.setAvailability.mockResolvedValue({ ok: true }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

const exam = {
  id: "e1", academyId: "a1", version: 3, opensAt: "2026-12-10T08:00:00Z", closesAt: "2026-12-10T10:00:00Z",
  serverNow: "2026-12-01T08:00:00Z", workStartedAt: null,
} as unknown as Exam;

it("picks academy calendar days with the shared date input and saves them in academy time", async () => {
  render(<QueryClientProvider client={new QueryClient()}><AvailabilityDialog exam={exam} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Window" }));
  const dialog = await screen.findByRole("dialog", { name: "Online window" });
  // 08:00 UTC is 10:00 in Cairo: the same calendar day, whatever the browser's zone.
  expect(within(dialog).getByRole("button", { name: "Opening date" }).textContent).toContain("Dec 10, 2026");
  expect(within(dialog).queryByDisplayValue("2026-12-10")).toBeNull();

  fireEvent.click(within(dialog).getByRole("button", { name: "Closing date" }));
  fireEvent.click(await screen.findByRole("button", { name: /December 12th, 2026/ }));
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "Closing date" }).textContent).toContain("Dec 12, 2026"));

  fireEvent.click(within(dialog).getByRole("button", { name: "Save window" }));
  await waitFor(() => expect(mocks.setAvailability).toHaveBeenCalledWith(expect.objectContaining({
    opensAt: "2026-12-10T08:00:00.000Z", closesAt: "2026-12-12T10:00:00.000Z",
  })));
});
