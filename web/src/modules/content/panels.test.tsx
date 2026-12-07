// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";

const api = vi.hoisted(() => ({ loadLessonPanels: vi.fn(), reuseMaterial: vi.fn(), createAttachedAssessment: vi.fn() }));
vi.mock("./actions", () => api);
vi.mock("./field-actions", () => ({ useLessonTypes: () => ({ data: [] }), useLessonFields: () => ({ data: [] }) }));
vi.mock("@/lib/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/modules/navigation", () => ({ useCanonicalHref: () => (path: string) => path }));

import { publicationRefresh, lessonPanelOptions } from "./panels";
import { AssessmentPicker } from "./components/assessment-picker";
import { ReuseMaterial } from "./components/reuse";
import { LessonHistoryList } from "./components/history";

const result = () => ({
  history: { ok: true as const, value: { drafts: [], revisions: [] } },
  assessments: { ok: true as const, value: [{ id: "homework", title: "Homework", kind: "assignment" as const }] },
  sources: { ok: true as const, value: [{ id: "previous", title: "Previous lesson", items: [{ id: "notes", kind: "document" as const, title: "Published notes", assetId: "asset" }] }] },
});

beforeEach(() => {
  vi.clearAllMocks();
  api.loadLessonPanels.mockResolvedValue(result());
  api.reuseMaterial.mockResolvedValue({ ok: true, value: undefined });
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  HTMLElement.prototype.scrollIntoView ??= vi.fn();
});
afterEach(cleanup);

function mount(client: QueryClient) {
  render(<QueryClientProvider client={client}><TooltipProvider>
    <LessonHistoryList academyId="academy" lessonId="lesson" userId="author" live disabled={false} action={null} onAction={() => {}} />
    <ReuseMaterial academyId="academy" lessonId="lesson" version={1} disabled={false} onChange={async () => {}} />
    <AssessmentPicker academyId="academy" lessonId="lesson" version={1} items={[]} dirty={false} disabled={false} onAdd={() => {}} onCreated={async () => {}} />
  </TooltipProvider></QueryClientProvider>);
}

it("opens history and assessment options from the background cache without another request", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await client.prefetchQuery(lessonPanelOptions("academy", "lesson"));
  mount(client);
  expect((screen.getByRole("combobox", { name: "Assessment" }) as HTMLButtonElement).disabled).toBe(false);
  expect(await screen.findByText("No history yet.")).toBeTruthy();
  expect(screen.queryByRole("status", { name: "Loading history" })).toBeNull();
  expect(api.loadLessonPanels).toHaveBeenCalledTimes(1);
});

it("selects published material without fetching the source lesson", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await client.prefetchQuery(lessonPanelOptions("academy", "lesson"));
  mount(client);
  fireEvent.click(screen.getByRole("button", { name: "Reuse material" }));
  fireEvent.click(await screen.findByRole("combobox", { name: "Published lesson" }));
  fireEvent.click(await screen.findByRole("option", { name: "Previous lesson" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Material" }));
  fireEvent.click(await screen.findByRole("option", { name: "Document · Published notes" }));
  fireEvent.click(screen.getByRole("button", { name: "Copy material" }));
  await waitFor(() => expect(api.reuseMaterial).toHaveBeenCalledWith({ academyId: "academy", lessonId: "lesson", version: 1, sourceId: "previous", itemId: "notes" }));
  expect(api.loadLessonPanels).toHaveBeenCalledTimes(1);
});

it("refreshes cached options after content invalidation", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await client.prefetchQuery(lessonPanelOptions("academy", "lesson"));
  mount(client);
  api.loadLessonPanels.mockResolvedValue({ ...result(), assessments: { ok: true, value: [] } });
  await act(() => client.invalidateQueries({ queryKey: ["content", "academy"] }));
  await screen.findByText("No compatible assessments");
  expect(api.loadLessonPanels).toHaveBeenCalledTimes(2);
});

it("keeps assessments usable if history fails and retries the failed panel", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.loadLessonPanels.mockResolvedValue({ ...result(), history: { ok: false, message: "Could not load history." } });
  await client.prefetchQuery(lessonPanelOptions("academy", "lesson"));
  mount(client);
  expect((screen.getByRole("combobox", { name: "Assessment" }) as HTMLButtonElement).disabled).toBe(false);
  await screen.findByText("Could not load history.");
  api.loadLessonPanels.mockResolvedValue(result());
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("No history yet.")).toBeTruthy();
});

it("looks for a worker outcome around the due time and stops when it can't be near", () => {
  const now = Date.parse("2026-10-31T12:00:00Z");
  const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  const pending = (minutes: number) => ({ generation: 1, state: "pending" as const, scheduledFor: at(minutes), scheduledBy: null, attempts: 0, nextAttemptAt: at(minutes), reason: null, publishedRevision: null });
  expect(publicationRefresh(null, now)).toBe(false);
  expect(publicationRefresh({ ...pending(0), state: "published" }, now)).toBe(false);
  expect(publicationRefresh(pending(5), now)).toBe(300_000);
  expect(publicationRefresh(pending(600), now)).toBe(3_600_000);
  expect(publicationRefresh(pending(0), now)).toBe(30_000);
  expect(publicationRefresh(pending(-10), now)).toBe(30_000);
  expect(publicationRefresh(pending(-16), now)).toBe(false);
});
