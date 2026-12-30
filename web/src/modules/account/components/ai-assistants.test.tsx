// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ loadAiAssistants: vi.fn(), disconnectAiAssistant: vi.fn() }));
vi.mock("../ai-assistants", () => api);
const clipboard = vi.hoisted(() => ({ copyText: vi.fn() }));
vi.mock("@/lib/clipboard", () => clipboard);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "staff" } }) }));
vi.mock("../preferences", () => ({ useTimeFormat: () => ({ format: "24h" }) }));

import { TooltipProvider } from "@/components/ui/tooltip";
import { AiAssistantSettings } from "./ai-assistants";

const connection = { id: "a".repeat(32), clientLabel: "ChatGPT", academyName: "Code Camp", canEditDrafts: false, connectedAt: "2026-12-28T10:00:00Z", expiresAt: "2026-12-28T11:00:00Z" };
function mount() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TooltipProvider><AiAssistantSettings /></TooltipProvider></QueryClientProvider>);
}
beforeEach(() => {
  vi.clearAllMocks();
  clipboard.copyText.mockResolvedValue(undefined);
  api.loadAiAssistants.mockResolvedValue({ ok: true, userId: "staff", value: { available: true, serverUrl: "https://app.edra.test/api/mcp", connections: [connection] } });
});
afterEach(cleanup);

it("shows the server address to copy and the member's connections", async () => {
  mount();
  expect(await screen.findByText("https://app.edra.test/api/mcp")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Copy server address" }));
  await waitFor(() => expect(clipboard.copyText).toHaveBeenCalledWith("https://app.edra.test/api/mcp", expect.anything()));
  expect(screen.getByText("Code Camp")).toBeTruthy();
  expect(screen.getByText("Read only")).toBeTruthy();
});

it("disconnects an assistant after confirming", async () => {
  api.disconnectAiAssistant.mockResolvedValue({ ok: true });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
  const dialog = within(await screen.findByRole("alertdialog"));
  api.loadAiAssistants.mockResolvedValue({ ok: true, userId: "staff", value: { available: true, serverUrl: "https://app.edra.test/api/mcp", connections: [] } });
  fireEvent.click(dialog.getByRole("button", { name: "Disconnect" }));
  await waitFor(() => expect(api.disconnectAiAssistant).toHaveBeenCalledWith(connection.id));
  expect(await screen.findByText("No connected assistants")).toBeTruthy();
});

it("says when connections are unavailable on this deployment", async () => {
  api.loadAiAssistants.mockResolvedValue({ ok: true, userId: "staff", value: { available: false, serverUrl: null, connections: [] } });
  mount();
  expect(await screen.findByText("AI assistant connections aren’t available here yet.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Copy server address" })).toBeNull();
});
