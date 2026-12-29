// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { advanceBrowserScope } from "@/lib/browser-scope";
import type { ConcernDetail, ConcernMessage, ConcernThread } from "../validation";
import { concernKeys } from "../queries";
import { ConcernLauncher, ConcernPanelProvider, useConcernPanel } from "./panel";
beforeAll(async () => { await import("./panel-sheet"); });
import { messageText, typeMessage } from "./editor.testing";

const state = vi.hoisted(() => ({
  academyId: "academy-a", userId: "user-a", role: "admin", mobile: false,
  rpc: vi.fn(), members: vi.fn(), avatars: vi.fn(), live: vi.fn(), inboxLive: vi.fn(),
  createConcern: vi.fn(), startDirectConcern: vi.fn(), sendConcernMessage: vi.fn(), editConcernMessage: vi.fn(), deleteConcernMessage: vi.fn(), setConcernReaction: vi.fn(), markConcernRead: vi.fn(),
  addConcernParticipants: vi.fn(), removeConcernParticipant: vi.fn(), settleConcern: vi.fn(), reopenConcern: vi.fn(), recoverConcern: vi.fn(), setConcernMuted: vi.fn(), renameConcern: vi.fn(), linkConcernEntity: vi.fn(), unlinkConcernEntity: vi.fn(), updateConcernLinks: vi.fn(), links: [] as unknown[],
}));
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: state.userId }, activeAcademy: { id: state.academyId, role: state.role }, academies: [{ id: state.academyId, slug: "north", name: "North" }, { id: "academy-other", slug: "south", name: "South" }] }) }));
vi.mock("@/modules/account/browser", () => ({ accountName: (profile: { full_name: string }) => profile.full_name, resolveProfileAvatars: state.avatars }));
vi.mock("@/modules/staff", async (original) => ({ ...await original<typeof import("@/modules/staff")>(), fetchTeamMembers: state.members, staffQueryKeys: { members: (user: string, academy: string) => ["staff", user, academy, "members"] } }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: state.rpc }) }));
vi.mock("../actions", () => ({ createConcern: state.createConcern, startDirectConcern: state.startDirectConcern, sendConcernMessage: state.sendConcernMessage, editConcernMessage: state.editConcernMessage, deleteConcernMessage: state.deleteConcernMessage, setConcernReaction: state.setConcernReaction, markConcernRead: state.markConcernRead,
  addConcernParticipants: state.addConcernParticipants, removeConcernParticipant: state.removeConcernParticipant, settleConcern: state.settleConcern, reopenConcern: state.reopenConcern, recoverConcern: state.recoverConcern, setConcernMuted: state.setConcernMuted, renameConcern: state.renameConcern, linkConcernEntity: state.linkConcernEntity, unlinkConcernEntity: state.unlinkConcernEntity, updateConcernLinks: state.updateConcernLinks }));
vi.mock("../live", () => ({ useConcernLive: (args: unknown) => { state.live(args); return { status: "live", typers: ["untrusted"], reconnect: vi.fn() }; }, useConcernInboxLive: (scope: unknown) => { state.inboxLive(scope); return { status: "live" }; } }));

const stamp = new Date().toISOString();
function message(seq: number, extra: Partial<ConcernMessage> = {}): ConcernMessage {
  return { id: `message-${seq}`, concernId: "concern-1", seq, revision: seq, body: `Message ${seq}`, authorId: "user-a", authorName: "Mona", mentions: [], createdAt: stamp, editedAt: null, deletedAt: null, replyTo: null, reactions: [], attachments: [], records: [], ...extra };
}
function detail(extra: Partial<ConcernDetail> = {}): ConcernDetail {
  return { id: "concern-1", title: "Attendance follow-up", status: "ongoing", createdAt: stamp, createdBy: "user-a", settledAt: null, outcome: null, lastSeq: 2, muted: false,
    version: 1, settledBy: null, settledByName: null, canManage: true, direct: false,
    participants: [{ userId: "user-a", name: "Mona", avatarPath: null, lastReadSeq: 0, readAt: null }, { userId: "user-b", name: "Omar", avatarPath: "omar.webp", lastReadSeq: 1, readAt: stamp }], ...extra };
}
let currentDetail: ConcernDetail;
let currentMessages: ConcernMessage[];
const observers: { callback: IntersectionObserverCallback; root: Element | Document | null; nodes: Set<Element>; active: boolean }[] = [];
const clients: QueryClient[] = [];
function emit(seq: number, visible = true) {
  for (const observer of observers.filter((item) => item.active)) {
    const nodes = [...observer.nodes].filter((node) => (node as HTMLElement).dataset.concernSeq === String(seq));
    if (nodes.length) observer.callback(nodes.map((node) => ({ target: node, isIntersecting: visible, intersectionRect: { height: visible ? 40 : 0 } }) as IntersectionObserverEntry), {} as IntersectionObserver);
  }
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((done) => { resolve = done; }); return { resolve, promise }; }

beforeEach(() => {
  vi.clearAllMocks(); state.links = [];
  state.academyId = "academy-a"; state.userId = "user-a"; state.role = "admin"; state.mobile = false;
  currentDetail = detail(); currentMessages = [message(1), message(2)]; observers.length = 0;
  state.members.mockResolvedValue([
    { user_id: "user-a", role: "owner", suspended_at: null, profiles: { full_name: "Mona" } },
    { user_id: "user-b", role: "instructor", suspended_at: null, profiles: { full_name: "Omar" } },
    { user_id: "suspended", suspended_at: stamp, profiles: { full_name: "Suspended" } },
    { user_id: "user-c", role: "admin", suspended_at: null, profiles: { full_name: "Salma" } },
  ]);
  state.avatars.mockResolvedValue({ "omar.webp": "https://avatar.example/temporary" });
  state.markConcernRead.mockImplementation(async ({ seq }) => ({ ok: true, lastReadSeq: seq, readAt: stamp }));
  state.sendConcernMessage.mockImplementation(async (input) => ({ ok: true, message: message(3, { id: input.messageId, body: input.body, mentions: input.mentions }) }));
  state.editConcernMessage.mockImplementation(async (input) => ({ ok: true, message: message(1, { body: input.body, revision: 10, editedAt: stamp, mentions: input.mentions }) }));
  state.deleteConcernMessage.mockResolvedValue({ ok: true, message: message(1, { revision: 11, body: null, deletedAt: stamp }) });
  state.setConcernReaction.mockImplementation(async ({ emoji, on }) => ({ ok: true, message: message(1, { revision: 12 + state.setConcernReaction.mock.calls.length, reactions: on ? [{ emoji, userIds: ["user-a"] }] : [] }) }));
  state.createConcern.mockImplementation(async (input) => ({ ok: true, concernId: input.concernId, message: message(1) }));
  state.rpc.mockImplementation(async (name: string, input: Record<string, unknown>) => {
    if (name === "concern_unread") return { data: { concerns: 3, messages: 91, mentions: 1 }, error: null };
    if (name === "concern_detail") return { data: currentDetail, error: null };
    if (name === "concern_messages_page") return { data: { messages: currentMessages, hasMore: false, cursor: 2 }, error: null };
    if (name === "concern_inbox") return { data: { concerns: input.p_status === "settled" ? [] : [{ id: "concern-1", academyId: "academy-a", title: "Attendance follow-up", status: "ongoing", updatedAt: stamp, muted: false, lastReadSeq: 0, unread: 2, unreadMentions: 0, last: { seq: 2, authorId: "user-a", authorName: "Mona", body: "Message 2", deleted: false, createdAt: stamp } }], hasMore: false }, error: null };
    if (name === "search_concerns") return { data: [], error: null };
    if (name === "concern_history") return { data: [
      { id: "h1", kind: "created", occurredAt: stamp, actorId: "user-a", actorName: "Mona", subjectId: null, subjectName: null, note: null },
      { id: "h2", kind: "settled", occurredAt: stamp, actorId: "user-a", actorName: "Mona", subjectId: null, subjectName: null, note: "First outcome" },
      { id: "h3", kind: "reopened", occurredAt: stamp, actorId: "user-a", actorName: "Mona", subjectId: null, subjectName: null, note: "New evidence" },
    ], error: null };
    if (name === "concern_message_changes") return { data: { messages: [], cursor: 2, hasMore: false }, error: null };
    if (name === "set_concern_focus") return { data: null, error: null };
    if (name === "concern_links") return { data: state.links, error: null };
    if (name === "concern_record_search") {
      const student = { kind: "student", id: "33333333-3333-4333-8333-333333333333", label: "Sara Ali Hassan", info: "Grade 11", groupName: "East" };
      const exam = { kind: "exam", id: "77777777-7777-4777-8777-777777777777", label: "Midterm" };
      const lesson = { kind: "content_lesson", id: "88888888-8888-4888-8888-888888888888", label: "Gravity", artwork: "physics/atom" };
      const items = input.p_offset ? [exam, { ...exam, id: "other", label: "Final" }] : [student, student, exam, lesson];
      return { data: { items: items.filter(item => item.label.includes(String(input.p_query))), hasMore: !input.p_offset && !input.p_query }, error: null };
    }
    throw new Error(`Unexpected RPC ${name}`);
  });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: state.mobile, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class {
    record: typeof observers[number];
    constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit) { this.record = { callback, root: options.root ?? null, nodes: new Set(), active: true }; observers.push(this.record); }
    observe(node: Element) { this.record.nodes.add(node); }
    disconnect() { this.record.active = false; }
  });
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollTo = vi.fn();
});
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }); clients.push(client);
  let control: ReturnType<typeof useConcernPanel> = null;
  function Page() { const [page, setPage] = useState("Home"); control = useConcernPanel(); return <main><h1>{page}</h1><button onClick={() => setPage("Team")}>Navigate within academy</button></main>; }
  const ui = () => <QueryClientProvider client={client}><ConcernPanelProvider><ConcernLauncher /><Page /></ConcernPanelProvider></QueryClientProvider>;
  const result = render(ui());
  return { ...result, client, ui, getControl: () => control };
}
async function openChat() {
  fireEvent.click(screen.getByRole("button", { name: "Open concerns" }));
  fireEvent.click(await screen.findByRole("button", { name: /Attendance follow-up/ }));
  await screen.findByLabelText("Message");
}
async function menu(seq = 1) {
  const item = document.querySelector(`[data-concern-seq="${seq}"]`)! as HTMLElement;
  fireEvent.keyDown(within(item).getByRole("button", { name: "Message actions" }), { key: "Enter" });
}

describe("floating concern panel consumers", () => {
  it("opens with C on the latest chat, navigates rows, and toggles closed", async () => {
    const original = state.rpc.getMockImplementation()!;
    state.rpc.mockImplementation(async (name, input) => {
      const result = await original(name, input);
      return name === "concern_inbox" ? { ...result, data: { ...result.data, concerns: [
        { ...result.data.concerns[0], id: "staff-room", title: "Staff room", pinned: true, updatedAt: "2025-01-01T00:00:00Z" },
        ...result.data.concerns,
      ] } } : result;
    });
    mount();
    fireEvent.keyDown(window, { key: "c" });
    const latest = await screen.findByRole("button", { name: /Attendance follow-up/ });
    await waitFor(() => expect(document.activeElement).toBe(latest));
    fireEvent.keyDown(latest, { key: "ArrowUp" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Staff room/ }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(latest);
    fireEvent.keyDown(latest, { key: "c" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.keyDown(window, { key: "c" });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /Attendance follow-up/ })));
  });

  it("focuses search with slash and opens direct chat results with arrows and Enter", async () => {
    const original = state.rpc.getMockImplementation()!;
    state.rpc.mockImplementation(async (name, input) => name === "search_concerns" ? { data: [
      { concernId: "direct-1", academyId: "academy-a", title: "Direct message", direct: true, peerName: "Remote colleague", status: "ongoing", messageId: null, seq: null, body: null, authorName: null, media: null, createdAt: stamp },
      { concernId: "direct-2", academyId: "academy-a", title: "Direct message", direct: true, peerName: "Remote teammate", status: "ongoing", messageId: null, seq: null, body: null, authorName: null, media: null, createdAt: stamp },
    ], error: null } : original(name, input));
    mount();
    fireEvent.keyDown(window, { key: "c" });
    const latest = await screen.findByRole("button", { name: /Attendance follow-up/ });
    await waitFor(() => expect(document.activeElement).toBe(latest));
    fireEvent.keyDown(latest, { key: "/" });
    const input = screen.getByLabelText("Search people, concerns and messages");
    await waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.change(input, { target: { value: "Remote" } });
    const top = await screen.findByRole("button", { name: /Remote colleague/ });
    expect(input.getAttribute("aria-activedescendant")).toBe(top.parentElement!.id);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toBe(screen.getByRole("button", { name: /Remote teammate/ }).parentElement!.id);
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith("concern_detail", expect.objectContaining({ p_concern_id: "direct-2" })));
  });

  it("loads server unread totals collapsed, opens, and persists chat/draft across academy page navigation and close", async () => {
    mount();
    await screen.findByLabelText("91 unread messages");
    expect(state.rpc.mock.calls.map(([name]) => name)).toEqual(["concern_unread"]);
    await openChat();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Message")));
    typeMessage(screen.getByLabelText("Message"), "Keep my draft");
    fireEvent.click(screen.getByRole("button", { name: "Navigate within academy", hidden: true }));
    expect(screen.getByRole("heading", { name: "Team", hidden: true })).toBeTruthy();
    expect(messageText(screen.getByLabelText("Message"))).toBe("Keep my draft");
    fireEvent.click(screen.getByRole("button", { name: "Close concerns" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open concerns" })));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open concerns" }));
    expect(messageText(await screen.findByLabelText("Message"))).toBe("Keep my draft");
    expect(state.rpc.mock.calls.filter(([name]) => name === "concern_messages_page")).toHaveLength(1);
  });

  it.each(["academy", "account", "preview"])("clears visible scope/cache and fences late detail activation on %s changes", async (transition) => {
    const mounted = mount();
    const late = deferred<{ data: ConcernDetail; error: null }>();
    state.rpc.mockImplementation((name) => name === "concern_detail" ? late.promise : Promise.resolve({ data: { concerns: 0, messages: 0, mentions: 0 }, error: null }));
    let activation!: Promise<unknown>;
    act(() => { activation = mounted.getControl()!.openConcern({ academyId: "academy-a", concernId: "late" }); });
    await screen.findByRole("status", { name: "Opening concern" });
    if (transition === "academy") state.academyId = "academy-b";
    if (transition === "account") state.userId = "user-b";
    if (transition === "preview") advanceBrowserScope();
    mounted.rerender(mounted.ui());
    await act(async () => { late.resolve({ data: detail({ title: "Private old title" }), error: null }); await activation; });
    expect(screen.queryByText("Private old title")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(mounted.client.getQueryData(concernKeys.detail({ academyId: "academy-a", userId: "user-a" }, "late"))).toBeUndefined());
    expect(state.inboxLive.mock.calls.map(([scope]) => scope)).toContainEqual({ academyId: state.academyId, userId: state.userId });
    const calls = state.rpc.mock.calls.length;
    await expect(mounted.getControl()!.openConcern({ academyId: "different-academy", concernId: "other" })).resolves.toBe("different_academy");
    expect(state.rpc.mock.calls).toHaveLength(calls);
  });

  it("rechecks notification-style activation even with cached detail, and denies before showing old content", async () => {
    const mounted = mount();
    mounted.client.setQueryData(concernKeys.detail({ academyId: "academy-a", userId: "user-a" }, "concern-1"), detail());
    state.rpc.mockImplementation(async (name) => name === "concern_detail" ? { data: null, error: { code: "42501" } } : { data: { concerns: 0, messages: 0, mentions: 0 }, error: null });
    await act(async () => { expect(await mounted.getControl()!.openConcern({ academyId: "academy-a", concernId: "concern-1" })).toBe("unavailable"); });
    expect(screen.getByText("You no longer have access to this concern.")).toBeTruthy();
    expect(screen.queryByText("Attendance follow-up")).toBeNull();
    expect(state.rpc.mock.calls.some(([name]) => name === "concern_messages_page")).toBe(false);
  });

  it("picks people and a title, then creates on the first message and reuses both IDs after a failed attempt", async () => {
    mount();
    state.createConcern.mockResolvedValueOnce({ ok: false, code: "invalid_participant", message: "Someone you selected is no longer active staff." });
    fireEvent.click(screen.getByRole("button", { name: "Open concerns" }));
    fireEvent.click(await screen.findByRole("button", { name: "New concern" }));
    await screen.findByRole("button", { name: "Omar" });
    expect(screen.queryByText("Suspended")).toBeNull();
    expect(screen.queryByRole("button", { name: "Mona" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Follow up" } });
    expect(screen.getByRole("button", { name: "Continue" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Everyone" }));
    expect(screen.getByRole("button", { name: "Omar" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Follow up" });
    expect(state.createConcern).not.toHaveBeenCalled();
    typeMessage(screen.getByLabelText("Message"), "Please check attendance");
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry send" }));
    await waitFor(() => expect(state.createConcern).toHaveBeenCalledTimes(2));
    expect(state.createConcern.mock.calls[1][0]).toEqual(state.createConcern.mock.calls[0][0]);
    expect(state.createConcern.mock.calls[0][0]).toMatchObject({ academyId: "academy-a", title: "Follow up", body: "Please check attendance", wholeTeam: true });
  });

  it("keeps a failed send payload, retries its message ID, and merges success without replacing history", async () => {
    const mounted = mount(); await openChat();
    state.sendConcernMessage.mockResolvedValueOnce({ ok: false, code: "reply_unavailable", message: "The message you replied to was deleted." });
    const first = document.querySelector('[data-concern-seq="1"]');
    typeMessage(screen.getByLabelText("Message"), "Check https://example.com");
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry send" }));
    await screen.findByRole("link", { name: "https://example.com" });
    await screen.findByRole("status", { name: "Sent" });
    expect(state.sendConcernMessage.mock.calls[1][0]).toEqual(state.sendConcernMessage.mock.calls[0][0]);
    expect(document.querySelector('[data-concern-seq="1"]')).toBe(first);
    expect(messageText(screen.getByLabelText("Message"))).toBe("");
    expect(mounted.client.getQueryData<ConcernThread>(concernKeys.thread({ academyId: "academy-a", userId: "user-a" }, "concern-1"))?.messages).toHaveLength(3);
  });

  it("offers author editing, preserves failed input, marks edits and clears deleted text/quotes", async () => {
    mount(); await openChat();
    fireEvent.click(within(document.querySelector('[data-concern-seq="1"]') as HTMLElement).getByRole("button", { name: "Edit" }));
    state.editConcernMessage.mockResolvedValueOnce({ ok: false, code: "edit_expired", message: "Messages can only be edited within five minutes of sending." });
    typeMessage(screen.getByLabelText("Message"), "Corrected");
    fireEvent.click(screen.getByRole("button", { name: "Save edit" }));
    await screen.findByText("Messages can only be edited within five minutes of sending.");
    expect(messageText(screen.getByLabelText("Message"))).toBe("Corrected");
    fireEvent.click(screen.getByRole("button", { name: "Save edit" }));
    await screen.findByText("(edited)");
    await waitFor(() => expect(messageText(screen.getByLabelText("Message"))).toBe(""));
    expect(screen.getByText("Corrected")).toBeTruthy();
    await menu(); fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("Corrected")).toBeNull());
    expect(screen.queryByText("Message deleted")).toBeNull();
  });

  it("shows settled outcome, disables conversation writes, and still records only visible/focused receipts", async () => {
    currentDetail = detail({ status: "settled", outcome: "Attendance corrected", settledAt: stamp });
    mount(); await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Open concerns" })); });
    fireEvent.click(await screen.findByRole("button", { name: /Attendance follow-up/ }));
    await screen.findByText("Attendance corrected");
    expect(screen.queryByLabelText("Message")).toBeNull();
    expect(screen.queryByRole("button", { name: "Message actions" })).toBeNull();
    expect(state.markConcernRead).not.toHaveBeenCalled();
    const panel = screen.getByRole("dialog"); within(panel).getByRole("button", { name: "Close concerns" }).focus();
    act(() => emit(1));
    await waitFor(() => expect(state.markConcernRead).toHaveBeenCalledWith({ academyId: "academy-a", concernId: "concern-1", seq: 1 }));
    expect(state.markConcernRead.mock.calls.some(([input]) => input.seq === 2)).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Close concerns" }));
    act(() => emit(2));
    expect(state.markConcernRead).toHaveBeenCalledTimes(1);
  });

  it("supports narrow modal focus/escape, receipt disclosure and generic advisory typing", async () => {
    state.mobile = true;
    mount(); await openChat();
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    (document.querySelector("main button") as HTMLButtonElement).focus();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(screen.getByText("Typing activity")).toBeTruthy();
    expect(screen.queryByText("untrusted")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Read by Omar" }));
    await screen.findByText("Omar");
    expect(document.querySelector('time[datetime="' + stamp + '"]')).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open concerns" }));
  });

  it("renames an ongoing concern in settings and cancels on Escape without closing", async () => {
    mount(); await openChat();
    state.renameConcern.mockImplementation(async () => { currentDetail = { ...currentDetail, title: "Attendance escalation" }; return { ok: true, state: { concernId: "concern-1", status: "ongoing", version: 1 } }; });
    const heading = screen.getByRole("heading", { name: "Attendance follow-up" });
    fireEvent.click(within(heading).getByRole("button"));
    fireEvent.click(screen.getByRole("button", { name: "Rename concern" }));
    fireEvent.keyDown(screen.getByLabelText("Concern title"), { key: "Escape" });
    expect(screen.queryByLabelText("Concern title")).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Rename concern" }));
    fireEvent.change(screen.getByLabelText("Concern title"), { target: { value: "  Attendance escalation " } });
    fireEvent.keyDown(screen.getByLabelText("Concern title"), { key: "Enter" });
    await screen.findByRole("heading", { name: "Attendance escalation" });
    expect(state.renameConcern).toHaveBeenCalledTimes(1);
    expect(state.renameConcern.mock.calls[0][0]).toMatchObject({ academyId: state.academyId, concernId: "concern-1", title: "Attendance escalation" });
  });

  it("does not offer rename on a settled concern", async () => {
    currentDetail = detail({ status: "settled", outcome: "Attendance corrected", settledAt: stamp }); mount();
    fireEvent.click(screen.getByRole("button", { name: "Open concerns" }));
    fireEvent.click(await screen.findByRole("button", { name: /Attendance follow-up/ }));
    await screen.findByText("Attendance corrected");
    fireEvent.click(screen.getByRole("button", { name: "Attendance follow-up" }));
    expect(screen.queryByRole("button", { name: "Rename concern" })).toBeNull();
    expect(screen.queryByLabelText("Concern title")).toBeNull();
  });

  it("lets any staff member start a private chat from search and shows it without a loading step", async () => {
    state.role = "instructor"; mount();
    currentDetail = detail({ direct: true, canManage: false });
    state.startDirectConcern.mockImplementation(async (input) => { const sent = message(3, { id: input.messageId, body: input.body }); currentMessages = [...currentMessages, sent]; return { ok: true, concernId: "concern-1", academyId: "academy-a", message: sent }; });
    fireEvent.click(screen.getByRole("button", { name: "Open concerns" }));
    fireEvent.change(await screen.findByLabelText("Search people, concerns and messages"), { target: { value: "om" } });
    fireEvent.click(await screen.findByRole("button", { name: "Omar" }));
    await screen.findByRole("heading", { name: "Omar" });
    typeMessage(screen.getByLabelText("Message"), "Hi Omar");
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByText("Hi Omar")).toBeTruthy();
    await screen.findByRole("button", { name: "Omar" });
    expect(screen.getByText("Hi Omar")).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Opening concern" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Omar" })).toBeTruthy();
    expect(state.startDirectConcern.mock.calls[0][0]).toMatchObject({ academyId: "academy-a", userId: "user-b", body: "Hi Omar" });
    expect(state.createConcern).not.toHaveBeenCalled();
    // Private chats expose people and ID without record management.
    expect(screen.getByRole("button", { name: "Attach" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Omar" }));
    expect(screen.getByRole("button", { name: "Copy concern ID" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Link a record" })).toBeNull();
    expect(state.rpc.mock.calls.some(([name]) => name === "concern_links")).toBe(false);
  });

  it("sends message records with or without text, keeps them for retry and shows unavailable records safely", async () => {
    state.role = "instructor";
    currentDetail = detail({ canManage: false });
    const gone = { kind: "session" as const, id: "55555555-5555-4555-8555-555555555555", label: null };
    currentMessages = [message(1), message(2, { records: [gone] })];
    mount(); await openChat();
    // An unavailable record says so and opens nothing.
    const unavailable = await screen.findByText("Unavailable record");
    expect(unavailable.closest("a")).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy concern ID" })).toBeNull();
    // Opening a chat focuses its text box; pick only after that, as a person would.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Message")));
    fireEvent.click(screen.getByRole("button", { name: "Attach" }));
    fireEvent.click(await screen.findByRole("option", { name: "Edra record" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back to attachments" }));
    fireEvent.click(await screen.findByRole("option", { name: "Edra record" }));
    const option = await screen.findByRole("option", { name: /Sara Ali/ });
    expect(option.textContent).toBe("Sara AliGrade 11 · East");
    expect(screen.getByRole("option", { name: /Midterm/ })).toBeTruthy();
    const list = screen.getByRole("option", { name: "Load more" }).closest('[role="listbox"]')!;
    Object.defineProperties(list, { scrollHeight: { value: 900 }, clientHeight: { value: 400 } });
    fireEvent.scroll(list, { target: { scrollTop: 450 } });
    await screen.findByRole("option", { name: /Final/ });
    expect(screen.getAllByRole("option", { name: /Midterm/ })).toHaveLength(1);
    fireEvent.click(option);
    const chosen = await screen.findByRole("list", { name: "Records to send" });
    expect(within(chosen).getByText("Sara Ali Hassan")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Attach" }));
    fireEvent.click(await screen.findByRole("option", { name: "Edra record" }));
    const search = await screen.findByLabelText("Search records");
    await screen.findByRole("option", { name: /Midterm/ });
    expect(screen.queryByRole("option", { name: /Sara Ali/ })).toBeNull();
    fireEvent.change(search, { target: { value: "Sara" } });
    await screen.findByText("No records");
    fireEvent.keyDown(search, { key: "Escape" });
    state.sendConcernMessage.mockResolvedValueOnce({ ok: false, code: "record_unavailable", message: "A record is no longer available. Remove it and try again." });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByText("A record is no longer available. Remove it and try again.")).toBeTruthy();
    const sent = state.sendConcernMessage.mock.calls[0][0];
    expect(sent).toMatchObject({ academyId: "academy-a", concernId: "concern-1", body: null, attachmentIds: [], records: [{ kind: "student", id: "33333333-3333-4333-8333-333333333333" }] });
    expect(screen.queryByRole("list", { name: "Records to send" })).toBeNull();
    state.sendConcernMessage.mockImplementation(async (input) => ({ ok: true, message: message(3, { id: input.messageId, body: input.body, records: [{ kind: "student", id: "33333333-3333-4333-8333-333333333333", label: "Sara Ali", info: "Grade 11" }] }) }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry send" }));
    await waitFor(() => expect(state.sendConcernMessage).toHaveBeenCalledTimes(2));
    expect(state.sendConcernMessage.mock.calls[1][0]).toEqual(sent);
  });

  it("prioritizes linked records in both chat pickers without duplicating search hits or staged records", async () => {
    state.links = [
      { kind: "group", id: "44444444-4444-4444-8444-444444444444", label: "Physics B" },
      { kind: "exam", id: "77777777-7777-4777-8777-777777777777", label: "Midterm" },
      { kind: "group", id: "gone", label: null },
    ];
    mount(); await openChat();
    const box = await screen.findByLabelText("Message");
    await waitFor(() => expect(document.activeElement).toBe(box));
    await screen.findByText("Physics B");
    fireEvent.click(screen.getByRole("button", { name: "Attach" }));
    fireEvent.click(await screen.findByRole("option", { name: "Edra record" }));
    await screen.findByRole("option", { name: /Sara Ali/ });
    const options = screen.getAllByRole("option");
    expect(options.slice(0, 3).map(item => item.title)).toEqual(["Physics B", "Midterm", "Sara Ali Hassan"]);
    expect(screen.getAllByRole("option", { name: /Midterm/ })).toHaveLength(1);
    expect(screen.queryByRole("option", { name: /Unavailable/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Search records"), { target: { value: "physics" } });
    expect(screen.queryByRole("option", { name: /Midterm/ })).toBeNull();
    fireEvent.click(await screen.findByRole("option", { name: /Physics B/ }));
    await screen.findByRole("list", { name: "Records to send" });
    act(() => box.focus());
    typeMessage(box, "#");
    await screen.findByRole("option", { name: /Sara Ali/ });
    expect(screen.queryByRole("option", { name: /Physics B/ })).toBeNull();
    expect(screen.getAllByRole("option")[0].title).toBe("Midterm");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(within(screen.getByRole("list", { name: "Records to send" })).getByText("Midterm")).toBeTruthy();
    expect(state.sendConcernMessage).not.toHaveBeenCalled();
  });

  it("attaches records at the caret with #, without a second input or an accidental send", async () => {
    mount(); await openChat();
    const box = await screen.findByLabelText("Message");
    await waitFor(() => expect(document.activeElement).toBe(box));
    typeMessage(box, "Check #");
    await screen.findByRole("option", { name: /Midterm/ });
    expect(screen.queryByLabelText("Search records")).toBeNull();
    expect(document.activeElement).toBe(box);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    const chosen = await screen.findByRole("list", { name: "Records to send" });
    expect(within(chosen).getByText("Midterm")).toBeTruthy();
    expect(messageText(box)).toBe("Check ");
    typeMessage(box, "Check #Sara Ali");
    await screen.findByRole("option", { name: /Sara Ali/ });
    fireEvent.pointerDown(screen.getByRole("button", { name: "Mention participant" }));
    act(() => screen.getByRole("button", { name: "Mention participant" }).focus());
    await waitFor(() => expect(screen.queryByRole("option", { name: /Sara Ali/ })).toBeNull());
    expect(messageText(box)).toBe("Check #Sara Ali");
    act(() => box.focus());
    fireEvent.click(await screen.findByRole("option", { name: /Sara Ali/ }));
    expect(within(chosen).getByText("Sara Ali Hassan")).toBeTruthy();
    expect(messageText(box)).toBe("Check ");
    expect(state.sendConcernMessage).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(box));
    typeMessage(box, "Check #literal");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(state.sendConcernMessage).not.toHaveBeenCalled();
    await screen.findByText("No records");
    fireEvent.keyDown(box, { key: "Escape" });
    await waitFor(() => expect(screen.queryByText("No records")).toBeNull());
    expect(messageText(box)).toBe("Check #literal");
    expect(screen.getByLabelText("Message")).toBe(box);
  });

  it("omits manager creation for instructors and keeps list empty/error/search states distinct", async () => {
    state.role = "instructor"; mount();
    fireEvent.click(screen.getByRole("button", { name: "Open concerns" }));
    await screen.findByRole("button", { name: /Attendance follow-up/ });
    expect(screen.queryByRole("button", { name: "New concern" })).toBeNull();
    expect(state.rpc).toHaveBeenCalledWith("concern_inbox", expect.objectContaining({ p_academy_id: null }));
    expect(screen.getByRole("button", { name: "North" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "South" }));
    expect(screen.getByRole("button", { name: "South" }).getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith("concern_inbox", expect.objectContaining({ p_academy_id: "academy-other" })));
    fireEvent.click(screen.getByRole("button", { name: "South" }));
    expect(screen.queryByRole("button", { name: "Group" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Settled" }));
    await screen.findByText("No settled concerns");
    fireEvent.change(screen.getByLabelText("Search people, concerns and messages"), { target: { value: "absent" } });
    await screen.findByText("No matching people, concerns or messages");
    expect(state.rpc.mock.calls.filter(([name]) => name === "search_concerns")).toHaveLength(1);
  });

  it("lists chats from every academy and opens each in its own academy", async () => {
    const original = state.rpc.getMockImplementation()!;
    state.rpc.mockImplementation(async (name, input) => {
      const result = await original(name, input);
      return name === "concern_inbox" ? { ...result, data: { ...result.data, concerns: result.data.concerns.flatMap((entry: object) => [{ ...entry, academyId: "academy-other" }, { ...entry, id: "concern-north", title: "North chat" }]) } } : result;
    });
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Open concerns" }));
    const entry = await screen.findByRole("button", { name: /Attendance follow-up/ });
    // Mixed academies: the label takes the top row and the time moves beside the unread count.
    expect(within(entry).getByText("South")).toBeTruthy();
    expect(within(entry).getByLabelText("2 unread messages").parentElement?.nextElementSibling?.tagName).toBe("TIME");
    expect(within(screen.getByRole("button", { name: /North chat/ })).getByText("North")).toBeTruthy();
    fireEvent.click(entry);
    await screen.findByLabelText("Message");
    expect(state.rpc).toHaveBeenCalledWith("concern_detail", expect.objectContaining({ p_academy_id: "academy-other", p_concern_id: "concern-1" }));
    expect(state.rpc).toHaveBeenCalledWith("concern_unread", { p_academy_id: null });
  });

  it("narrows Individuals to chats with staff of the chosen academy", async () => {
    const original = state.rpc.getMockImplementation()!;
    const chat = (id: string, peer: string, name: string) => ({ id, academyId: "academy-a", title: "Direct message", status: "ongoing", updatedAt: stamp, muted: false, lastReadSeq: 1, unread: 0, unreadMentions: 0, direct: true,
      participants: [{ userId: peer, name, avatarPath: null }], last: null });
    state.rpc.mockImplementation(async (name, input) => name === "concern_inbox" && input.p_status === "direct"
      ? { data: { concerns: [chat("direct-omar", "user-b", "Omar"), chat("direct-salma", "user-c", "Salma")], hasMore: false }, error: null } : original(name, input));
    state.members.mockImplementation(async (academyId: string) => academyId === "academy-other" ? [{ user_id: "user-c", suspended_at: null, profiles: { full_name: "Salma" } }] : []);
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Open concerns" }));
    fireEvent.click(await screen.findByRole("button", { name: "Individuals" }));
    await screen.findByRole("button", { name: /Omar/ });
    fireEvent.click(screen.getByRole("button", { name: "South" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Omar/ })).toBeNull());
    expect(await screen.findByRole("button", { name: /Salma/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Omar/ })).toBeNull();
    expect(state.members).toHaveBeenCalledWith("academy-other", expect.anything());
  });

  it("recovers a search error and jumps to a historical result without reading unseen newer messages", async () => {
    const original = state.rpc.getMockImplementation()!;
    let failed = true;
    const waiting = deferred<{ data: ConcernThread; error: null }>();
    state.rpc.mockImplementation((name, input) => {
      if (name === "search_concerns") return Promise.resolve(failed
        ? { data: null, error: { code: "42501" } }
        : { data: [{ concernId: "concern-1", academyId: "academy-a", title: "Historical concern", status: "ongoing", messageId: "message-1", seq: 1, body: "Historical text", authorName: "Mona", createdAt: stamp }], error: null });
      if (name === "concern_messages_page") {
        if (input.p_before_seq === 2) return waiting.promise;
        const before = Number(input.p_before_seq ?? 61);
        const all = Array.from({ length: 60 }, (_, index) => message(index + 1)).filter((item) => item.seq < before);
        return Promise.resolve({ data: { messages: all.slice(-50), cursor: 60, hasMore: all.length > 50 }, error: null });
      }
      return original(name, input);
    });
    mount(); fireEvent.click(screen.getByRole("button", { name: "Open concerns" }));
    fireEvent.change(await screen.findByLabelText("Search people, concerns and messages"), { target: { value: "history" } });
    await screen.findByText("Could not search concerns"); failed = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    fireEvent.click(await screen.findByRole("button", { name: /Historical concern/ }));
    await screen.findByText("Opening message…");
    act(() => emit(60)); expect(state.markConcernRead).not.toHaveBeenCalled();
    await act(async () => waiting.resolve({ data: { messages: [message(1)], cursor: 60, hasMore: false }, error: null }));
    await waitFor(() => expect(document.activeElement?.getAttribute("data-concern-message")).toBe("message-1"));
    expect(document.querySelectorAll("[data-concern-message]")).toHaveLength(60);
    act(() => emit(1));
    await waitFor(() => expect(state.markConcernRead).toHaveBeenCalledWith(expect.objectContaining({ seq: 1 })));
    expect(state.markConcernRead.mock.calls.some(([input]) => input.seq === 60)).toBe(false);
  });

  it("preserves replies, selects a participant mention and toggles reactions through real commands/cache", async () => {
    mount(); await openChat();
    await menu(); fireEvent.click(await screen.findByRole("menuitem", { name: "Reply" }));
    expect(screen.getByText("Replying to yourself")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Message")));
    fireEvent.click(screen.getByRole("button", { name: "Mention participant" }));
    const option = await screen.findByRole("option", { name: "Omar" });
    expect(option.isConnected).toBe(true);
    fireEvent.pointerDown(option, { button: 0, pointerType: "mouse", isPrimary: true });
    fireEvent.mouseDown(option, { button: 0 });
    fireEvent.mouseUp(option, { button: 0 });
    fireEvent.click(option);
    await waitFor(() => expect(messageText(screen.getByLabelText("Message"))).toContain("<@user-b>"));
    typeMessage(screen.getByLabelText("Message"), "<@user-b> please check");
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(state.sendConcernMessage).toHaveBeenCalledWith(expect.objectContaining({ replyToId: "message-1", mentions: ["user-b"], body: "<@user-b> please check" })));
    const first = document.querySelector('[data-concern-seq="1"]')! as HTMLElement;
    fireEvent.click(within(first).getByRole("button", { name: "Add reaction" }));
    fireEvent.click(await screen.findByRole("button", { name: "React 👍" }));
    const reaction = await screen.findByRole("button", { name: "👍, 1 reactions" });
    expect(reaction.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(reaction);
    await waitFor(() => expect(screen.queryByRole("button", { name: "👍, 1 reactions" })).toBeNull());
    expect(state.setConcernReaction.mock.calls.map(([input]) => input.on)).toEqual([true, false]);
  });

  it("completes an in-flight send while collapsed without losing the attempt or reopening the panel", async () => {
    mount(); await openChat();
    const waiting = deferred<{ ok: true; message: ConcernMessage }>();
    state.sendConcernMessage.mockReturnValueOnce(waiting.promise);
    typeMessage(screen.getByLabelText("Message"), "Finish while closed");
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await screen.findByRole("status", { name: "Sending…" });
    expect(screen.getByText("Finish while closed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close concerns" }));
    const sentId = state.sendConcernMessage.mock.calls[0][0].messageId;
    await act(async () => waiting.resolve({ ok: true, message: message(3, { id: sentId, body: "Finish while closed" }) }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open concerns" }));
    await screen.findByText("Finish while closed");
    expect(messageText(screen.getByLabelText("Message"))).toBe("");
    expect(screen.queryByRole("status", { name: "Sending…" })).toBeNull();
    expect(state.sendConcernMessage).toHaveBeenCalledTimes(1);
  });


  it("keeps the mounted chat and draft through real TanStack child-route navigation", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }); clients.push(client);
    const root = createRootRoute({ component: () => <QueryClientProvider client={client}><ConcernPanelProvider><ConcernLauncher /><Outlet /></ConcernPanelProvider></QueryClientProvider> });
    const home = createRoute({ getParentRoute: () => root, path: "/home", component: () => <h1>Home route</h1> });
    const team = createRoute({ getParentRoute: () => root, path: "/team", component: () => <h1>Team route</h1> });
    const router = createRouter({ routeTree: root.addChildren([home, team]), history: createMemoryHistory({ initialEntries: ["/home"] }) });
    await router.load();
    render(<RouterProvider router={router} />);
    await screen.findByText("Home route"); await openChat();
    typeMessage(screen.getByLabelText("Message"), "Route draft");
    const original = screen.getByLabelText("Message");
    act(() => router.history.push("/team"));
    await screen.findByText("Team route");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByLabelText("Message")).toBe(original);
    expect(messageText(original)).toBe("Route draft");
    expect(state.rpc.mock.calls.filter(([name]) => name === "concern_messages_page")).toHaveLength(1);
  });


  it("keeps inbox failures distinct from an empty list and retries only the failed read", async () => {
    const original = state.rpc.getMockImplementation()!;
    let failed = true;
    state.rpc.mockImplementation((name, input) => name === "concern_inbox" && failed
      ? Promise.resolve({ data: null, error: { code: "42501" } }) : original(name, input));
    mount(); fireEvent.click(screen.getByRole("button", { name: "Open concerns" }));
    await screen.findByText("Could not load concerns");
    expect(screen.queryByText("No ongoing concerns")).toBeNull();
    expect(screen.getByLabelText("Search people, concerns and messages")).toBeTruthy();
    failed = false; fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByRole("button", { name: /Attendance follow-up/ });
    expect(state.rpc.mock.calls.filter(([name]) => name === "concern_unread")).toHaveLength(1);
  });

  it("shows a send at once and keeps an uncertain payload retryable (never discardable) through panel collapse", async () => {
    mount(); await openChat();
    state.sendConcernMessage.mockResolvedValueOnce({ ok: false, code: "unavailable", message: "Could not reach the server." })
      .mockResolvedValueOnce({ ok: false, code: "unavailable", message: "Could not reach the server." })
      .mockResolvedValueOnce({ ok: false, code: "unavailable", message: "Could not reach the server." });
    typeMessage(screen.getByLabelText("Message"), "Keep the original payload");
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(screen.getByText("Keep the original payload")).toBeTruthy();
    expect(messageText(screen.getByLabelText("Message"))).toBe("");
    await screen.findByRole("button", { name: "Retry send" }, { timeout: 4000 });
    expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close concerns" }));
    fireEvent.click(screen.getByRole("button", { name: "Open concerns" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry send" }));
    await screen.findByText("Keep the original payload");
    expect(state.sendConcernMessage).toHaveBeenCalledTimes(4);
    const inputs = state.sendConcernMessage.mock.calls.map(([input]) => input);
    expect(inputs.every((input) => JSON.stringify(input) === JSON.stringify(inputs[0]))).toBe(true);
  });


  it("settles with a written outcome on the shown version, retries uncertainty with the same request, and becomes read-only", async () => {
    mount(); await openChat();
    state.settleConcern.mockResolvedValueOnce({ ok: false, code: "unavailable", message: "Could not reach the server." })
      .mockResolvedValueOnce({ ok: false, code: "unavailable", message: "Could not reach the server." })
      .mockResolvedValueOnce({ ok: false, code: "unavailable", message: "Could not reach the server." })
      .mockImplementationOnce(async () => {
        currentDetail = detail({ status: "settled", outcome: "Parents informed", settledAt: stamp, settledBy: "user-a", settledByName: "Mona", version: 2 });
        return { ok: true, state: { concernId: "concern-1", status: "settled", version: 2 } };
      });
    fireEvent.click(screen.getByRole("button", { name: "Settle" }));
    expect(screen.queryByLabelText("Message")).toBeNull();
    expect((screen.getByRole("button", { name: "Settle concern" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Outcome"), { target: { value: "Parents informed" } });
    fireEvent.click(screen.getByRole("button", { name: "Settle concern" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry settlement" }, { timeout: 4000 }));
    await screen.findByText("Parents informed");
    const inputs = state.settleConcern.mock.calls.map(([input]) => input);
    expect(inputs).toHaveLength(4);
    expect(inputs.every((input) => JSON.stringify(input) === JSON.stringify(inputs[0]))).toBe(true);
    expect(inputs[0]).toMatchObject({ academyId: "academy-a", concernId: "concern-1", outcome: "Parents informed", expectedVersion: 1 });
    expect(screen.getByRole("heading", { name: "Outcome" })).toBeTruthy();
    expect(screen.queryByLabelText("Message")).toBeNull();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeTruthy();
  });

  it("keeps a reopening reason through a stale refusal and resubmits on the refreshed version", async () => {
    currentDetail = detail({ status: "settled", outcome: "Done", settledAt: stamp, version: 2 });
    mount(); await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Open concerns" })); });
    fireEvent.click(await screen.findByRole("button", { name: /Attendance follow-up/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Reopen" }));
    state.reopenConcern.mockImplementationOnce(async () => {
      currentDetail = detail({ status: "settled", outcome: "Done again", settledAt: stamp, version: 4 });
      return { ok: false, code: "stale", message: "This concern changed. Review the latest state and try again." };
    }).mockResolvedValueOnce({ ok: true, state: { concernId: "concern-1", status: "ongoing", version: 5 } });
    fireEvent.change(screen.getByLabelText("Reason for reopening"), { target: { value: "New evidence" } });
    fireEvent.click(screen.getByRole("button", { name: "Reopen concern" }));
    await screen.findByText("This concern changed. Review the latest state and try again.");
    await screen.findByText("Done again");
    expect((screen.getByLabelText("Reason for reopening") as HTMLTextAreaElement).value).toBe("New evidence");
    fireEvent.click(screen.getByRole("button", { name: "Reopen concern" }));
    await waitFor(() => expect(state.reopenConcern).toHaveBeenCalledTimes(2));
    const [first, second] = state.reopenConcern.mock.calls.map(([input]) => input);
    expect(first.expectedVersion).toBe(2); expect(second.expectedVersion).toBe(4);
    expect(second.requestId).not.toBe(first.requestId);
  });

  it("adds active non-participants and confirms removal; instructors see participants without management", async () => {
    currentDetail = detail({ participants: [...detail().participants].reverse() });
    mount(); await openChat();
    state.addConcernParticipants.mockResolvedValue({ ok: true, state: { concernId: "concern-1", status: "ongoing", version: 1 } });
    state.removeConcernParticipant.mockResolvedValue({ ok: true, state: { concernId: "concern-1", status: "ongoing", version: 1 } });
    fireEvent.click(screen.getByRole("button", { name: "Attendance follow-up" }));
    const people = within(await screen.findByRole("list", { name: "Participants" }));
    const [self, other] = people.getAllByRole("listitem");
    expect(within(self).getByText("Mona (you)")).toBeTruthy();
    expect(await within(self).findByText("Owner")).toBeTruthy();
    expect(within(self).queryByRole("button")).toBeNull();
    expect(within(other).getByText("Instructor")).toBeTruthy();
    expect(other.querySelector('[data-slot="avatar"]')).toBeTruthy();
    expect((await screen.findByRole("button", { name: "Link a record" })).getAttribute("data-variant")).toBe("outline");
    fireEvent.click(screen.getByRole("button", { name: "Add people" }));
    const picker = await screen.findByRole("listbox");
    expect(within(picker).queryByText("Omar")).toBeNull();
    expect(within(picker).queryByText("Suspended")).toBeNull();
    fireEvent.click(within(picker).getByText("Salma"));
    await waitFor(() => expect(state.addConcernParticipants).toHaveBeenCalledWith(expect.objectContaining({ academyId: "academy-a", concernId: "concern-1", userIds: ["user-c"] })));
    fireEvent.click(screen.getByRole("button", { name: "Remove Omar" }));
    expect(state.removeConcernParticipant).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(state.removeConcernParticipant).toHaveBeenCalledWith(expect.objectContaining({ userId: "user-b" })));
    expect(state.rpc.mock.calls.filter(([name]) => name === "concern_detail").length).toBeGreaterThan(1);
    cleanup(); clients.forEach((client) => client.clear());
    state.role = "instructor"; currentDetail = detail({ canManage: false });
    mount(); await openChat();
    expect(screen.queryByRole("button", { name: "Settle" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Attendance follow-up" }));
    await screen.findByRole("list", { name: "Participants" });
    expect(screen.queryByRole("button", { name: "Add people" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove Omar" })).toBeNull();
  });

  it("allows authorized removal of a suspended participant", async () => {
    currentDetail = detail({ participants: [...detail().participants,
      { userId: "suspended", name: "Paused staff", avatarPath: null, lastReadSeq: 0, readAt: null, suspended: true }] });
    state.removeConcernParticipant.mockResolvedValue({ ok: true, state: { concernId: "concern-1", status: "ongoing", version: 1 } });
    mount(); await openChat();
    fireEvent.click(screen.getByRole("button", { name: "Attendance follow-up" }));
    expect(await screen.findByText("Paused staff")).toBeTruthy();
    expect(screen.getByText("Suspended")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove Paused staff" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(state.removeConcernParticipant).toHaveBeenCalledWith(expect.objectContaining({ userId: "suspended" })));
  });

  it("treats a management refusal as a capability refresh but lost access as a purge", async () => {
    const mounted = mount(); await openChat();
    state.removeConcernParticipant.mockResolvedValueOnce({ ok: false, code: "not_permitted", message: "Only an Owner, Head Admin or Admin can do this." })
      .mockResolvedValueOnce({ ok: false, code: "forbidden", message: "You no longer have access to this concern." });
    fireEvent.click(screen.getByRole("button", { name: "Attendance follow-up" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove Omar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await screen.findByText("Only an Owner, Head Admin or Admin can do this.");
    expect(screen.getByRole("list", { name: "Participants" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove Omar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await screen.findByText("You no longer have access to this concern.");
    expect(screen.queryByText("Message 1")).toBeNull();
    expect(mounted.client.getQueryData(concernKeys.thread({ academyId: "academy-a", userId: "user-a" }, "concern-1"))).toBeUndefined();
  });

  it("opens settings from the ghost title and keeps the unsent draft when returning", async () => {
    mount(); await openChat();
    const header = screen.getByRole("heading", { name: "Attendance follow-up" }).closest("header")!;
    const buttons = within(header).getAllByRole("button");
    expect(buttons.map(button => button.getAttribute("aria-label") ?? button.textContent)).toEqual([
      "Back to concerns", "Attendance follow-up", "Settle", "Close concerns",
    ]);
    expect(buttons[1].getAttribute("data-variant")).toBe("ghost");
    const box = screen.getByLabelText("Message");
    await waitFor(() => expect(document.activeElement).toBe(box));
    typeMessage(box, "Draft #Sara");
    fireEvent.click(await screen.findByRole("option", { name: /Sara Ali/ }));
    fireEvent.click(buttons[1]);
    const settings = within(screen.getByRole("region", { name: "Concern settings" }));
    expect(settings.getByText("concern-1")).toBeTruthy();
    expect(settings.getByRole("button", { name: "Copy concern ID" })).toBeTruthy();
    expect(settings.getByRole("list", { name: "Participants" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to chat" }));
    expect(messageText(await screen.findByLabelText("Message"))).toBe("Draft ");
    expect(screen.getByText("Sara Ali Hassan")).toBeTruthy();
  });

  it("fits two linked records side by side without pagination", async () => {
    state.links = ["Exam A", "Exam B"].map(label => ({ kind: "exam", id: label, label }));
    mount(); await openChat();
    const strip = within(await screen.findByRole("region", { name: "Linked records" }));
    expect(strip.queryByRole("button", { name: "Next record" })).toBeNull();
    expect(strip.getAllByRole("listitem").map(item => item.classList.contains("flex-1"))).toEqual([true, true]);
    expect(strip.getAllByText("Exam")).toHaveLength(2);
  });

  it("stretches a single linked record across the strip", async () => {
    state.links = [{ kind: "exam", id: "Exam A", label: "Exam A" }];
    mount(); await openChat();
    const strip = within(await screen.findByRole("region", { name: "Linked records" }));
    expect(strip.queryByRole("button", { name: "Next record" })).toBeNull();
    expect(strip.getByRole("listitem").classList.contains("flex-1")).toBe(true);
  });

  it("returns from record settings to chat and displays only the linked titles, levels and lesson artwork", async () => {
    state.links = [
      { kind: "assignment", id: "assignment", destination: "assignment", label: "Homework", at: stamp },
      { kind: "exam", id: "exam", destination: "exam", label: "Midterm", level: "Grade 11", info: "Grade 11", at: stamp },
      { kind: "content_lesson", id: "lesson", destination: "lesson", label: "Forces", level: "Grade 10", info: "published", artwork: "physics/atom" },
    ];
    mount(); await openChat();
    const strip = await screen.findByRole("region", { name: "Linked records" });
    expect(within(strip).getByRole("button", { name: "Next record" })).toBeTruthy();
    expect(within(strip).getByRole("button", { name: "Collapse" }).classList.contains("aria-expanded:bg-transparent")).toBe(true);
    expect(within(strip).getByText("Homework").closest("a")?.textContent).toBe("HomeworkAssignment");
    const exam = within(strip).getByText("Midterm").closest("a");
    expect(exam?.textContent).toBe("MidtermGrade 11");
    const lesson = within(strip).getByText("Forces").closest("a");
    expect(lesson?.textContent).toBe("ForcesGrade 10");
    await waitFor(() => expect(lesson?.querySelector("img")?.src).toMatch(/^data:image\/svg/));
    fireEvent.click(screen.getByRole("button", { name: "Attendance follow-up" }));
    const remove = await screen.findByRole("button", { name: "Remove Midterm" });
    const art = lesson?.querySelector("img")?.src;
    expect(screen.getByText("Forces").closest("li")?.querySelector("img")?.src).toBe(art);
    fireEvent.click(screen.getByRole("button", { name: "Link a record" }));
    const option = await screen.findByRole("option", { name: /Gravity/ });
    expect(option.querySelector("img")?.src).toBe(art);
    fireEvent.click(option);
    expect((await screen.findByRole("button", { name: "Remove Gravity" })).closest("li")?.querySelector("img")?.src).toBe(art);
    expect(remove.textContent).toBe("");
    fireEvent.click(remove);
    fireEvent.click(screen.getByRole("button", { name: "Back to chat" }));
    await screen.findByLabelText("Message");
    expect(screen.getByRole("button", { name: "Back to concerns" })).toBeTruthy();
    expect(state.updateConcernLinks).not.toHaveBeenCalled();
  });

  it("links concern records from settings, keeps failures visible, and signals focus only while the open chat is visible and focused", async () => {
    const mounted = mount(); const mountedClient = () => mounted.client;
    await openChat();
    // Opening a chat focuses its text box; pick only after that, as a person would.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Message")));
    const focus = () => state.rpc.mock.calls.filter(([name]) => name === "set_concern_focus").map(([, input]) => input.p_concern_id);
    await waitFor(() => expect(focus()).toEqual(["concern-1"]));
    const tab = state.rpc.mock.calls.find(([name]) => name === "set_concern_focus")![1].p_client_id;
    expect(tab).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.queryByRole("button", { name: "Mute concern" })).toBeNull();
    // A record already shared in the conversation is offered in concern settings.
    const shared = { kind: "group" as const, id: "44444444-4444-4444-8444-444444444444", label: "Physics B", info: "Grade 11" };
    currentMessages = [...currentMessages, message(3, { body: null, records: [shared] })];
    await act(async () => { await mountedClient().invalidateQueries(); });
    await screen.findByText("Physics B");
    fireEvent.click(screen.getByRole("button", { name: "Attendance follow-up" }));
    expect(await screen.findByRole("heading", { name: "From this conversation" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Link a record" }));
    fireEvent.click(await screen.findByRole("option", { name: /Sara Ali/ }));
    fireEvent.click(within(screen.getByRole("region", { name: "From this conversation" })).getByRole("button", { name: "Add Physics B" }));
    state.updateConcernLinks.mockResolvedValueOnce({ ok: false, code: "record_unavailable", message: "A record is no longer available. Remove it and try again." });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("A record is no longer available. Remove it and try again.")).toBeTruthy();
    const sara = { kind: "student", id: "33333333-3333-4333-8333-333333333333" };
    expect(state.updateConcernLinks).toHaveBeenLastCalledWith({ academyId: "academy-a", concernId: "concern-1", add: [sara, { kind: "group", id: shared.id }], remove: [] });
    state.updateConcernLinks.mockImplementation(async () => { state.links = [{ ...sara, label: "Sara Ali" }, shared]; return { ok: true, links: state.links }; });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const strip = await screen.findByRole("region", { name: "Linked records" });
    expect(within(strip).getByText("Sara Ali")).toBeTruthy();
    expect(within(strip).queryByText(/^[12] \/ 2$/)).toBeNull();
    fireEvent.click(within(strip).getByRole("button", { name: "Collapse" }));
    fireEvent.click(await screen.findByRole("button", { name: "Show 2 attachments" }));
    expect(await screen.findByRole("region", { name: "Linked records" })).toBeTruthy();
    state.links = [];
    vi.mocked(document.hasFocus).mockReturnValue(false);
    act(() => { window.dispatchEvent(new Event("blur")); });
    await waitFor(() => expect(focus().at(-1)).toBeNull());
    vi.mocked(document.hasFocus).mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event("focus")); });
    await waitFor(() => expect(focus().at(-1)).toBe("concern-1"));
    fireEvent.click(screen.getByRole("button", { name: "Close concerns" }));
    await waitFor(() => expect(focus().at(-1)).toBeNull());
    expect(state.rpc.mock.calls.filter(([name]) => name === "set_concern_focus").every(([, input]) => input.p_client_id === tab && input.p_academy_id === "academy-a")).toBe(true);
  });

  it("offers only the Owner targeted recovery of a denied concern, then opens it after a fresh access check", async () => {
    state.role = "owner";
    let recovered = false;
    state.rpc.mockImplementation(async (name: string) => {
      if (name === "concern_detail") return recovered ? { data: detail(), error: null } : { data: null, error: { code: "42501" } };
      if (name === "concern_messages_page") return { data: { messages: currentMessages, hasMore: false, cursor: 2 }, error: null };
      return { data: { concerns: 0, messages: 0, mentions: 0 }, error: null };
    });
    state.recoverConcern.mockImplementation(async () => { recovered = true; return { ok: true, state: { concernId: "11111111-1111-4111-8111-111111111111", status: "settled", version: 2, recovered: true } }; });
    const mounted = mount();
    const id = "11111111-1111-4111-8111-111111111111";
    await act(async () => { expect(await mounted.getControl()!.openConcern({ academyId: "academy-a", concernId: id })).toBe("unavailable"); });
    expect((screen.getByLabelText("Concern ID or link") as HTMLInputElement).value).toBe(id);
    expect(state.recoverConcern).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Recover access" }));
    await screen.findByLabelText("Message");
    expect(state.recoverConcern).toHaveBeenCalledWith(expect.objectContaining({ academyId: "academy-a", concernId: id }));
    fireEvent.click(screen.getByRole("button", { name: "Back to concerns" }));
    fireEvent.click(screen.getByRole("button", { name: "Recover concern" }));
    fireEvent.change(screen.getByLabelText("Concern ID or link"), { target: { value: "not a concern" } });
    expect(screen.getByText("Enter a concern ID or a link that contains one.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Recover access" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Concern ID or link"), { target: { value: `https://edra.example/app/x?concern=${id.toUpperCase()}` } });
    expect((screen.getByRole("button", { name: "Recover access" }) as HTMLButtonElement).disabled).toBe(false);
    cleanup(); clients.forEach((client) => client.clear());
    state.role = "head_admin"; recovered = false;
    const head = mount();
    fireEvent.click(screen.getByRole("button", { name: "Open concerns" }));
    expect(screen.queryByRole("button", { name: "Recover concern" })).toBeNull();
    await act(async () => { await head.getControl()!.openConcern({ academyId: "academy-a", concernId: id }); });
    expect(screen.getByText("You no longer have access to this concern.")).toBeTruthy();
    expect(screen.queryByLabelText("Concern ID or link")).toBeNull();
  });
});
