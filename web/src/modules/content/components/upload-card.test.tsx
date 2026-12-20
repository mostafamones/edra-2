// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";

const media = vi.hoisted(() => ({ beginUpload: vi.fn(), finishDocument: vi.fn() }));
const storage = vi.hoisted(() => ({ upload: vi.fn() }));
vi.mock("../media-actions", () => media);
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ storage: { from: () => ({ upload: storage.upload }) } }) }));
vi.mock("@/modules/navigation", () => ({ useCanonicalHref: () => (href: string) => `/app/academy${href.slice(4)}` }));
vi.mock("@/components/shared/link", () => ({ default: ({ href, children, ...props }: { href: string; children: ReactNode }) => <a href={href} {...props}>{children}</a> }));
vi.mock("@/components/ui/sidebar", () => ({ useSidebar: () => ({ setOpenMobile: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() } }));

import { receiveTransfers, resetTransfers, startTransfer } from "../transfers";
import { UploadCard } from "./upload-card";

const pdf = () => new File(["x"], "notes.pdf", { type: "application/pdf" });
const show = () => render(<TooltipProvider><UploadCard academyId="academy" /></TooltipProvider>);

beforeEach(() => {
  media.beginUpload.mockResolvedValue({ ok: true, value: { path: "academy/asset.pdf" } });
  media.finishDocument.mockResolvedValue({ ok: true, value: null });
});
afterEach(() => { cleanup(); resetTransfers(); vi.clearAllMocks(); });

it("shows an upload away from its lesson, linking back, and hides it once the lesson's editor is open", async () => {
  let release!: () => void;
  storage.upload.mockReturnValue(new Promise(resolve => { release = () => resolve({ error: null }); }));
  show();
  act(() => startTransfer({ academyId: "academy", lessonId: "lesson", file: pdf() }));
  expect(screen.getByRole("status").textContent).toContain("notes.pdf");
  expect(screen.getByRole("link").getAttribute("href")).toBe("/app/academy/content/lesson");

  let stop!: () => void;
  act(() => { stop = receiveTransfers("academy:lesson", vi.fn()); });
  expect(screen.queryByRole("status")).toBeNull();
  act(() => stop());
  expect(screen.getByRole("status")).toBeTruthy();

  await act(async () => release());
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Uploaded"));
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("status")).toBeNull();
});

it("shows a failed upload and retries the same asset", async () => {
  storage.upload.mockResolvedValueOnce({ error: { message: "network" } }).mockResolvedValueOnce({ error: null });
  show();
  act(() => startTransfer({ academyId: "academy", lessonId: "lesson", file: pdf() }));
  expect((await screen.findByRole("alert")).textContent).toContain("Upload failed");
  const asset = media.beginUpload.mock.calls[0][0].assetId;

  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Uploaded"));
  expect(media.beginUpload.mock.calls[1][0].assetId).toBe(asset);
});

it("ignores another academy's uploads", () => {
  storage.upload.mockReturnValue(new Promise(() => {}));
  show();
  act(() => startTransfer({ academyId: "other", lessonId: "lesson", file: pdf() }));
  expect(screen.queryByRole("status")).toBeNull();
});
