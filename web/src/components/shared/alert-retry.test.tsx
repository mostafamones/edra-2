// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AlertRetry } from "./alert-retry";

const { reportAlert } = vi.hoisted(() => ({ reportAlert: vi.fn() }));
vi.mock("@/modules/reports", () => ({ reportAlert }));
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ state: { matches: [{ routeId: "/app/$academySlug/students" }], location: { href: "/app/my-academy/students?search=private" } } }),
}));

afterEach(() => {
  cleanup();
  reportAlert.mockReset();
});

it("keeps retry and reporting separate and sends only template metadata", async () => {
  reportAlert.mockResolvedValue("saved");
  const retry = vi.fn();
  render(<AlertRetry onClick={retry} source="students/list" />);
  const retryButton = screen.getByRole("button", { name: "Retry" });
  expect(retryButton.textContent).toBe("");
  fireEvent.click(retryButton);
  expect(retry).toHaveBeenCalledTimes(1);
  expect(reportAlert).not.toHaveBeenCalled();

  const reportButton = screen.getByRole("button", { name: "Report issue" });
  fireEvent.click(reportButton);
  await screen.findByRole("button", { name: "Report sent" });
  fireEvent.click(reportButton);
  expect(reportAlert.mock.calls).toEqual([[{ data: {
    id: expect.any(String),
    route: "/app/$academySlug/students",
    source: "students/list",
  } }]]);
  expect(retry).toHaveBeenCalledTimes(1);
});

it("reuses the report ID after a failed submission", async () => {
  reportAlert.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce("saved");
  render(<AlertRetry onClick={vi.fn()} source="students/list" />);
  fireEvent.click(screen.getByRole("button", { name: "Report issue" }));
  fireEvent.click(await screen.findByRole("button", { name: "Report issue" }));
  await screen.findByRole("button", { name: "Report sent" });
  expect(reportAlert).toHaveBeenCalledTimes(2);
  expect(reportAlert.mock.calls[0]).toEqual(reportAlert.mock.calls[1]);
});
