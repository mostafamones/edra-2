// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { forwardRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TodaySessions } from "./today";

const mocks = vi.hoisted(() => ({ openSheet: vi.fn() }));
vi.mock("@/components/shared/sheet-stack", () => ({ useOpenSheet: () => mocks.openSheet }));
vi.mock("../queries", async (original) => ({
  ...(await original<typeof import("../queries")>()),
  fetchLiveSessions: async () => ({ nextCursor: null, sessions: [{
    id: "s1", scheduleId: "sch", scheduleTitle: "Physics G10", startedAt: "2026-12-01T08:00:00Z", autoEndAt: "2026-12-01T10:00:00Z",
  }] }),
  fetchSessionHistory: async () => ({ nextCursor: null, sessions: [] }),
}));
vi.mock("./name", () => ({ useSessionName: () => ({ title: undefined, canName: false }), occurrenceName: () => undefined, ScheduleHint: () => null, NameInput: () => null }));
vi.mock("./use-schedule-options", () => ({ useScheduleOptions: () => ({ schedules: { data: undefined } }) }));
vi.mock("./use-start-session", () => ({ useStartSession: () => ({ start: vi.fn(), pendingId: null }) }));
vi.mock("./end-dialog", () => ({ EndSessionDialog: () => null }));
vi.mock("@/modules/navigation", () => ({ useCanonicalHref: () => (path: string) => path }));
vi.mock("@/components/shared/link", () => ({
  default: forwardRef<HTMLAnchorElement, { href: string; children: React.ReactNode }>(function Link({ href, children }, ref) { return <a ref={ref} href={href}>{children}</a>; }),
}));

beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); mocks.openSheet.mockReset(); });

it("opens the live session's summary with the card's title link as the element to return focus to", async () => {
  render(<QueryClientProvider client={new QueryClient()}><TodaySessions academy={{ id: "a1", role: "admin" } as never} /></QueryClientProvider>);
  const title = await screen.findByRole("link", { name: "Physics G10" });
  fireEvent.contextMenu(title);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Summary" }));
  await waitFor(() => expect(mocks.openSheet).toHaveBeenCalledWith({ kind: "session", sessionId: "s1" }, title));
});
