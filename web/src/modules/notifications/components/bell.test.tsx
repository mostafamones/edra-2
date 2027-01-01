// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { NotificationItem } from "../validation";

const ids = { academy: "11111111-1111-4111-8111-111111111111", concern: "22222222-2222-4222-8222-222222222222", message: "33333333-3333-4333-8333-333333333333", n1: "44444444-4444-4444-8444-444444444444", n2: "55555555-5555-4555-8555-555555555555" };
const state = vi.hoisted(() => ({ rpc: vi.fn(), openConcern: vi.fn() }));
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "user-a" }, activeAcademy: { id: "11111111-1111-4111-8111-111111111111", slug: "north" } }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: state.rpc }) }));
vi.mock("@/modules/concerns/shell", async (original) => ({ ...await original<typeof import("@/modules/concerns/shell")>(), useConcernPanel: () => ({ openConcern: state.openConcern }) }));

const { NotificationBell } = await import("./bell");

const stamp = "2026-11-05T06:00:00.000Z";
const item = (extra: Partial<NotificationItem> = {}): NotificationItem => ({
  id: ids.n1, kind: "concern_message", academyId: ids.academy, concernId: ids.concern, concernTitle: "Late fees", direct: false, messageId: ids.message,
  actorName: "Mona", createdAt: stamp, readAt: null, body: "Please check", media: null, deleted: false, ...extra,
});
let items: NotificationItem[];
let unread: number;

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><TooltipProvider><NotificationBell /></TooltipProvider></QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  items = [item(), item({ id: ids.n2, kind: "concern_settled", messageId: null, body: null, readAt: stamp, concernTitle: "Bus route" })];
  unread = 1;
  state.rpc.mockImplementation(async (name: string) => {
    if (name === "notification_unread") return { data: { count: unread }, error: null };
    if (name === "notification_inbox") return { data: { items, hasMore: false }, error: null };
    if (name === "mark_notifications_read") { unread = 0; return { data: { marked: 1 }, error: null }; }
    return { data: null, error: null };
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("staff notification bell", () => {
  it("shows the unread total and loads the list only when opened", async () => {
    mount();
    const bell = await screen.findByRole("button", { name: "Notifications, 1 unread" });
    expect(state.rpc).not.toHaveBeenCalledWith("notification_inbox", expect.anything());
    fireEvent.click(bell);
    expect(await screen.findByText("Late fees")).toBeTruthy();
    expect(screen.getByText("Mona: Please check")).toBeTruthy();
    expect(screen.getByText("Mona settled this concern")).toBeTruthy();
  });

  it("opens the concern at its message and marks the notification read", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Notifications, 1 unread" }));
    fireEvent.click(await screen.findByText("Late fees"));
    expect(state.openConcern).toHaveBeenCalledWith({ academyId: ids.academy, concernId: ids.concern, messageId: ids.message });
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith("mark_notifications_read", { p_academy_id: ids.academy, p_ids: [ids.n1] }));
  });

  it("titles a direct message with the other person and shows only its text", async () => {
    items = [item({ direct: true, concernTitle: "Omar Said", actorName: "Omar", body: "Are you free?" })];
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Notifications, 1 unread" }));
    expect(await screen.findByText("Omar Said")).toBeTruthy();
    expect(screen.getByText("Are you free?")).toBeTruthy();
  });

  it("marks all read", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Notifications, 1 unread" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark all read" }));
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith("mark_notifications_read", { p_academy_id: ids.academy }));
  });
});
