// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type TusOptions = { onProgress: (sent: number, total: number) => void; onSuccess: () => void; onError: (error: Error) => void };
const tus = vi.hoisted(() => ({ last: null as null | { options: TusOptions; start: ReturnType<typeof vi.fn>; abort: ReturnType<typeof vi.fn> } }));
vi.mock("tus-js-client", () => ({
  Upload: class {
    start = vi.fn(); abort = vi.fn(async () => undefined);
    constructor(_file: File, readonly options: TusOptions) { tus.last = this; }
    findPreviousUploads() { return Promise.resolve([]); }
    resumeFromPreviousUpload() {}
  },
}));
const actions = vi.hoisted(() => ({ beginUpload: vi.fn(), finishDocument: vi.fn() }));
vi.mock("./media-actions", () => actions);
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast: toasts }));

import { advanceBrowserScope } from "@/lib/browser-scope";
import { readAwayTransfers, readTransfer, receiveTransfers, resetTransfers, startTransfer, transferKey } from "./transfers";

const ACADEMY = "00000000-0000-4000-8000-000000000001", LESSON = "00000000-0000-4000-8000-000000000002";
const key = transferKey(ACADEMY, LESSON);
const ticket = { ok: true, value: { assetId: "x", path: null, upload: { endpoint: "https://video.bunnycdn.com/tusupload", headers: { AuthorizationSignature: "s", AuthorizationExpire: "1", VideoId: "v", LibraryId: "1" }, expiresAt: 1 } } };
const video = () => new File([new Uint8Array(8)], "lecture.mp4", { type: "video/mp4", lastModified: 1 });
const started = () => vi.waitFor(() => expect(tus.last?.start).toHaveBeenCalled());

beforeEach(() => { localStorage.clear(); tus.last = null; actions.beginUpload.mockResolvedValue(ticket); });
afterEach(() => { resetTransfers(); vi.clearAllMocks(); });

describe("lesson upload transfers", () => {
  it("keeps uploading without an editor and hands the finished upload to the next editor", async () => {
    startTransfer({ academyId: ACADEMY, lessonId: LESSON, file: video() });
    await started();
    tus.last!.options.onProgress(4, 8);
    expect(readTransfer(key)).toMatchObject({ status: "uploading", progress: 50 });
    expect(readAwayTransfers()).toEqual([expect.objectContaining({ key, progress: 50 })]);
    tus.last!.options.onSuccess();
    await vi.waitFor(() => expect(readTransfer(key)?.status).toBe("done"));
    expect(toasts.success).toHaveBeenCalled();

    const received = vi.fn();
    receiveTransfers(key, received);
    expect(received).toHaveBeenCalledWith(expect.objectContaining({ kind: "explanation", title: "lecture.mp4", assetId: readTransferId() }), undefined);
    expect(readTransfer(key)).toBeNull();
  });

  it("delivers straight to a mounted editor without background toasts", async () => {
    const received = vi.fn();
    receiveTransfers(key, received);
    startTransfer({ academyId: ACADEMY, lessonId: LESSON, file: video() });
    await started();
    tus.last!.options.onProgress(8, 8);
    tus.last!.options.onSuccess();
    await vi.waitFor(() => expect(received).toHaveBeenCalled());
    expect(readAwayTransfers()).toEqual([]);
    expect(toasts.success).not.toHaveBeenCalled();
  });

  it("ignores a second upload for the same lesson while one runs", async () => {
    startTransfer({ academyId: ACADEMY, lessonId: LESSON, file: video() });
    startTransfer({ academyId: ACADEMY, lessonId: LESSON, file: video() });
    await started();
    expect(actions.beginUpload).toHaveBeenCalledTimes(1);
  });

  it("retries a failed upload against the same asset", async () => {
    startTransfer({ academyId: ACADEMY, lessonId: LESSON, file: video() });
    await started();
    const id = readTransferId();
    tus.last!.options.onError(new Error("network"));
    await vi.waitFor(() => expect(readTransfer(key)).toMatchObject({ status: "failed", error: "Video upload failed. Retry the upload." }));
    expect(toasts.error).toHaveBeenCalled();
    const failed = readTransfer(key)!;
    startTransfer({ academyId: ACADEMY, lessonId: LESSON, file: failed.file, id: failed.id });
    await vi.waitFor(() => expect(actions.beginUpload).toHaveBeenCalledTimes(2));
    expect(actions.beginUpload.mock.calls[1][0]).toMatchObject({ assetId: id });
  });

  it("resumes the same asset when the same file is chosen again after a reload", async () => {
    startTransfer({ academyId: ACADEMY, lessonId: LESSON, file: video() });
    await started();
    const id = readTransferId();
    resetTransfers(); // A reload drops in-memory transfers but keeps local storage.
    startTransfer({ academyId: ACADEMY, lessonId: LESSON, file: video() });
    await vi.waitFor(() => expect(actions.beginUpload).toHaveBeenCalledTimes(2));
    expect(actions.beginUpload.mock.calls[1][0]).toMatchObject({ assetId: id });
  });

  it("stops an upload once the browser session changes", async () => {
    startTransfer({ academyId: ACADEMY, lessonId: LESSON, file: video() });
    await started();
    advanceBrowserScope();
    tus.last!.options.onProgress(1, 8);
    await vi.waitFor(() => expect(readTransfer(key)).toBeNull());
    expect(tus.last!.abort).toHaveBeenCalled();
  });

  it("rejects oversized documents without contacting the server", () => {
    startTransfer({ academyId: ACADEMY, lessonId: LESSON, file: new File([new Uint8Array(26 * 1024 * 1024)], "notes.pdf", { type: "application/pdf" }) });
    expect(readTransfer(key)).toMatchObject({ status: "failed" });
    expect(actions.beginUpload).not.toHaveBeenCalled();
  });
});

function readTransferId() { return actions.beginUpload.mock.calls[0][0].assetId as string; }
