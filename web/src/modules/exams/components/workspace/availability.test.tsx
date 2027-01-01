// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Exam } from "../../types";
import { AvailabilityDialog } from "./availability";

const mocks = vi.hoisted(() => ({ setAvailability: vi.fn() }));
vi.mock("../../actions", () => ({ setExamAvailability: mocks.setAvailability }));
vi.mock("@/modules/auth", () => ({ useAcademyScope: () => () => true, useAuth: () => ({ user: null }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

// The picker opens on the current month and labels are year-relative, so pin the clock to the fixture's month.
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-01T08:00:00Z")); vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} }); mocks.setAvailability.mockResolvedValue({ ok: true }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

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

  const closingTime = within(dialog).getByRole("textbox", { name: "Closing time" });
  fireEvent.change(closingTime, { target: { value: "12:07 pm" } });
  fireEvent.blur(closingTime);
  fireEvent.click(within(dialog).getByRole("button", { name: "Save window" }));
  await waitFor(() => expect(mocks.setAvailability).toHaveBeenCalledWith(expect.objectContaining({
    opensAt: "2026-12-10T08:00:00.000Z", closesAt: "2026-12-12T10:07:00.000Z",
  })));
});

it("enables Save as soon as a typed closing time makes the window valid, without a blur", async () => {
  render(<QueryClientProvider client={new QueryClient()}><AvailabilityDialog exam={exam} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Window" }));
  const dialog = await screen.findByRole("dialog", { name: "Online window" });
  const closingTime = within(dialog).getByRole("textbox", { name: "Closing time" });
  const save = within(dialog).getByRole("button", { name: "Save window" }) as HTMLButtonElement;
  // Opens at 10:00 academy time, so 9 AM closes before it opens.
  fireEvent.change(closingTime, { target: { value: "9 am" } });
  expect(save.disabled).toBe(true);
  fireEvent.change(closingTime, { target: { value: "11 am" } });
  expect(save.disabled).toBe(false);
  fireEvent.click(save);
  await waitFor(() => expect(mocks.setAvailability).toHaveBeenCalledWith(expect.objectContaining({ closesAt: "2026-12-10T09:00:00.000Z" })));
});

it("locks the opening time once the exam has opened", async () => {
  const opened = { ...exam, serverNow: exam.opensAt! };
  render(<QueryClientProvider client={new QueryClient()}><AvailabilityDialog exam={opened} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Window" }));
  const dialog = await screen.findByRole("dialog", { name: "Online window" });
  expect(within(dialog).getByRole("textbox", { name: "Opening time" }).hasAttribute("disabled")).toBe(true);
  expect(within(dialog).getByRole("textbox", { name: "Closing time" }).hasAttribute("disabled")).toBe(false);
});
