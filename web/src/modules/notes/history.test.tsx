// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AcademicNotes } from "./history";
import { listNotes } from "./actions";

vi.mock("./actions", () => ({ listNotes: vi.fn() }));
vi.mock("@/components/shared/records/card", () => ({ RecordCard: () => <a href="/staff">Private record</a> }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const example = { id: "n", author: "Teacher", created: "2026-12-18T12:00:00Z", body: "Excellent work",
  records: [{ kind: "exam" as const, label: "Friday exam" }] };

it("shows only the title and type on a parent report and keeps the private link in the request body", async () => {
  vi.mocked(listNotes).mockResolvedValue([example]);
  const source = { kind: "report" as const, token: "AABBCCDDEEFF" };
  render(<QueryClientProvider client={new QueryClient()}><AcademicNotes source={source} /></QueryClientProvider>);
  expect(await screen.findByText("Excellent work")).toBeTruthy();
  expect(screen.getByText("Exam")).toBeTruthy();
  expect(screen.getByText("Friday exam")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
  expect(listNotes).toHaveBeenCalledWith({ data: { source, offset: 0 } });
});

it("uses the student's initial page without a second request or a staff link", () => {
  render(<QueryClientProvider client={new QueryClient()}><AcademicNotes source={{ kind: "portal", academyId: "a" }} initial={[example]} /></QueryClientProvider>);
  expect(screen.getByText("Excellent work")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
  expect(listNotes).not.toHaveBeenCalled();
});
