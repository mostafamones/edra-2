// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SessionRequestError } from "../queries";
import type { SessionDetail } from "../types";
import { SessionSheet } from "./sheet";

const mocks = vi.hoisted(() => ({ fetchSession: vi.fn() }));
vi.mock("../queries", async (original) => ({ ...(await original<typeof import("../queries")>()), fetchSession: mocks.fetchSession }));
vi.mock("./name", () => ({ useSessionName: (_: unknown, session?: { scheduleTitle: string }) => ({ title: session?.scheduleTitle, canName: false }) }));
vi.mock("@/modules/navigation", () => ({ useCanonicalHref: () => (path: string) => `https://app.test${path}` }));
vi.mock("@/modules/staff", () => ({ StaffPreview: ({ name }: { name: string }) => <span>{name}</span> }));
vi.mock("@/components/shared/link", () => ({ default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a> }));

const session = {
  id: "s1", academyId: "a1", scheduleId: "sch", scheduleTitle: "Physics G10", scheduleKind: "weekly", state: "ended", mandatory: true,
  startedAt: "2026-12-01T08:00:00Z", autoEndAt: "2026-12-01T10:00:00Z", startedBy: "u1", startedByName: "Mona", location: "Room 3",
  audience: "group", groupName: "Group A", levelId: "l", levelName: "Grade 10", trackName: null,
  endedAt: "2026-12-01T09:30:00Z", endedBy: "u1", endedByName: "Mona", endReason: "manual",
  sessionArchivedAt: null, sessionArchivedByName: null, archiveNote: null, archiveEvents: [], archiveImpact: null, yearOpen: true,
  permittedActions: { archive: true, restore: false }, roster: [{}, {}],
} as unknown as SessionDetail;

const academy = { id: "a1", name: "Science", slug: "science", role: "admin" } as never;

function show() {
  const onClose = vi.fn();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <SessionSheet academy={academy} sessionId="s1" onClose={onClose} attendance={<p>Attendance summary</p>} lessons={<p>Taught lessons</p>} />
  </QueryClientProvider>);
  return onClose;
}

beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); mocks.fetchSession.mockReset(); });

describe("SessionSheet", () => {
  it("shows the session's facts and attendance summary, links its page and keeps lessons on their own tab", async () => {
    mocks.fetchSession.mockResolvedValue(session);
    const onClose = show();
    const sheet = await screen.findByRole("dialog", { name: "Physics G10" });
    expect(await within(sheet).findByText("Attendance summary")).toBeTruthy();
    expect(within(sheet).getByText("Room 3")).toBeTruthy();
    expect(within(sheet).getByText("Group A")).toBeTruthy();
    expect(within(sheet).getByRole("link", { name: /Open session/ }).getAttribute("href")).toBe("https://app.test/app/attendance/s1");
    fireEvent.mouseDown(within(sheet).getByRole("tab", { name: "Lessons" }), { button: 0, ctrlKey: false });
    expect(await within(sheet).findByText("Taught lessons")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("says a missing session doesn't exist rather than offering a retry", async () => {
    mocks.fetchSession.mockRejectedValue(new SessionRequestError(404));
    show();
    expect(await screen.findByText("This session does not exist in this academy.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("offers a retry after a read that is not retried automatically", async () => {
    mocks.fetchSession.mockRejectedValueOnce(new SessionRequestError(403)).mockResolvedValue(session);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("dialog", { name: "Physics G10" })).toBeTruthy();
  });
});
