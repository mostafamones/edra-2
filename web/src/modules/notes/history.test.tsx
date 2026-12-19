// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NoteContext } from "./trigger";
import { AcademicNotes } from "./history";
import { deleteNote, listNotes } from "./actions";

vi.mock("./actions", () => ({ listNotes: vi.fn(), deleteNote: vi.fn() }));
vi.mock("@/components/shared/records/card", () => ({ RecordCard: () => <a href="/staff">Private record</a> }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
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

it.each(["popover", "overview"] as const)("shows lesson notes without attachments in %s", async variant => {
  vi.mocked(listNotes).mockResolvedValue([{ ...example, subject: "Student", parent: false, student: false,
    records: [{ kind: "content_lesson", id: "lesson", label: "Lesson" }] }]);
  render(<QueryClientProvider client={new QueryClient()}><TooltipProvider>
    <AcademicNotes variant={variant} source={{ kind: "content_lesson", academyId: "a", id: "lesson" }} />
  </TooltipProvider></QueryClientProvider>);
  if (variant === "popover") {
    const trigger = await screen.findByRole("button", { name: /Open academic notes/ });
    expect(screen.queryByText("Excellent work")).toBeNull();
    fireEvent.click(trigger);
  } else {
    expect(await screen.findByRole("heading", { name: "Academic notes" })).toBeTruthy();
  }
  expect(await screen.findByText("Excellent work")).toBeTruthy();
  expect(screen.getByText("Teacher")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.queryByText("Staff only")).toBeNull();
});

it("opens the composer for the first note from a student card and closes the popover", async () => {
  const compose = vi.fn();
  vi.mocked(listNotes).mockResolvedValue([]);
  render(<QueryClientProvider client={new QueryClient()}><TooltipProvider><NoteContext.Provider value={compose}>
    <AcademicNotes variant="popover" compact source={{ kind: "student", academyId: "a", id: "s" }} addTarget={{ studentId: "s" }} />
  </NoteContext.Provider></TooltipProvider></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: /Open academic notes/ }));
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(compose).toHaveBeenCalledWith({ studentId: "s" });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it.each(["assignment", "exam"] as const)("shows the student in a small card for %s notes", async kind => {
  vi.mocked(listNotes).mockResolvedValue([{ ...example, subject: "Sara Ali", parent: false, student: false, records: [] }]);
  render(<QueryClientProvider client={new QueryClient()}><TooltipProvider>
    <AcademicNotes variant="popover" source={{ kind, academyId: "a", id: "x" }} />
  </TooltipProvider></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: /Open academic notes/ }));
  expect(screen.getByText("Sara Ali").closest('[data-slot="card"]')).toBeTruthy();
  expect(screen.getByText("Excellent work")).toBeTruthy();
});

it("only offers deletion for the caller's note and requires confirmation", async () => {
  const own = { ...example, subject: "Sara", student: true, parent: false, records: [], canDelete: true };
  const other = { ...own, id: "other", body: "Another note", canDelete: false };
  vi.mocked(listNotes).mockResolvedValueOnce([own, other]).mockResolvedValue([other]);
  vi.mocked(deleteNote).mockResolvedValue(true);
  render(<QueryClientProvider client={new QueryClient()}><TooltipProvider>
    <AcademicNotes variant="popover" source={{ kind: "student", academyId: "a", id: "s" }} />
  </TooltipProvider></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: /Open academic notes/ }));
  fireEvent.click(screen.getByRole("button", { name: "Delete note" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(deleteNote).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Delete note" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await screen.findByRole("button", { name: "Open academic notes, 1 note", hidden: true });
  expect(deleteNote).toHaveBeenCalledWith({ data: { academyId: "a", id: "n" } });
  expect(screen.queryByText("Excellent work")).toBeNull();
  expect(screen.getByText("Another note")).toBeTruthy();
});
