import type { Upload as TusUpload } from "tus-js-client";
import { toast } from "sonner";
import { browserScopeGeneration } from "@/lib/browser-scope";
import { createClient } from "@/lib/supabase/client";
import { newUuid } from "@/lib/uuid";
import { beginUpload, finishDocument } from "./media-actions";
import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES, unwrapContent, type ContentItem } from "./types";

/**
 * Lesson uploads that outlive the editor: a transfer keeps running while staff move around the app (client-side
 * navigation only; a reload or closed tab stops it). One transfer per lesson. A finished upload is handed to the
 * lesson's editor when one is mounted, otherwise on its next mount. A reload falls back to the Unattached uploads list,
 * and choosing the same file again for the lesson resumes the same provider video from where it stopped. Away from the
 * lesson's editor, the staff sidebar shows each upload's progress, failure and retry.
 */

export type Transfer = {
  key: string; academyId: string; lessonId: string; id: string; file: File; parent?: ContentItem;
  status: "uploading" | "done" | "failed"; progress: number; error: string; item?: ContentItem;
};
type Receiver = (item: ContentItem, parent?: ContentItem) => void;

export const MAX_VIDEO_BYTES = 2 * 1024 ** 3;
export const isVideo = (file: File) => file.type.startsWith("video/");
const transfers = new Map<string, Transfer>();
const receivers = new Map<string, Receiver>();
const running = new Map<string, TusUpload>();
const listeners = new Set<() => void>();

export const transferKey = (academyId: string, lessonId: string) => `${academyId}:${lessonId}`;
export function readTransfer(key: string) { return transfers.get(key) ?? null; }
export function subscribeTransfers(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

// Transfers whose lesson editor is not mounted, for the sidebar card; rebuilt on change so the snapshot stays stable.
const NONE: Transfer[] = [];
let away = NONE;
/** Uploads to show outside their lesson's editor. */
export function readAwayTransfers() { return away; }
function notify() {
  const next = [...transfers.values()].filter(t => !receivers.has(t.key));
  away = next.length ? next : NONE;
  for (const listener of listeners) listener();
}

function put(key: string, transfer: Transfer | null) {
  if (transfer) transfers.set(key, transfer); else transfers.delete(key);
  guardUnload();
  notify();
}
function patch(key: string, id: string, change: Partial<Transfer>) {
  const current = transfers.get(key);
  // A newer transfer for the lesson replaced this one; late events from the old one are ignored.
  if (current?.id === id) put(key, { ...current, ...change });
}

// Leaving the app while bytes are still moving loses them, so ask first.
let guarding = false;
const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
function guardUnload() {
  if (typeof window === "undefined") return;
  const active = [...transfers.values()].some(t => t.status === "uploading");
  if (active === guarding) return;
  guarding = active;
  if (active) window.addEventListener("beforeunload", protect); else window.removeEventListener("beforeunload", protect);
}

if (typeof window !== "undefined") window.addEventListener("edra-session-reset", resetTransfers);

/** Registers the mounted editor for a lesson and hands it any upload that finished while it was away. */
export function receiveTransfers(key: string, receiver: Receiver) {
  receivers.set(key, receiver);
  toast.dismiss(`upload:${key}`);
  const done = transfers.get(key);
  if (done?.status === "done") deliver(done); else notify();
  return () => { if (receivers.get(key) === receiver) { receivers.delete(key); notify(); } };
}

/** Clears a finished or failed upload; a finished one stays in the lesson's Unattached uploads list. */
export function dismissTransfer(key: string) {
  if (transfers.get(key)?.status !== "uploading") put(key, null);
}

function deliver(transfer: Transfer) {
  const receiver = receivers.get(transfer.key);
  if (!receiver || !transfer.item) return false;
  put(transfer.key, null);
  receiver(transfer.item, transfer.parent);
  return true;
}

// Interrupted uploads by lesson and file, so picking the same file again after a reload reuses its provider video.
const RESUME = "edra:content-uploads", RESUME_MS = 24 * 60 * 60 * 1000;
type Resumable = Record<string, { assetId: string; at: number }>;
const fileKey = (lessonId: string, file: File) => [lessonId, file.name, file.size, file.lastModified].join(":");
function resumable(): Resumable {
  try {
    const all = JSON.parse(localStorage.getItem(RESUME) ?? "{}") as Resumable;
    return Object.fromEntries(Object.entries(all).filter(([, entry]) => typeof entry?.assetId === "string" && Date.now() - entry.at < RESUME_MS));
  } catch { return {}; }
}
function remember(lessonId: string, file: File, assetId: string | null) {
  try {
    const all = resumable(), key = fileKey(lessonId, file);
    if (assetId) all[key] = { assetId, at: Date.now() }; else delete all[key];
    localStorage.setItem(RESUME, JSON.stringify(all));
  } catch { /* Storage can be full or blocked; resuming after a reload is a convenience. */ }
}

/** Starts (or, with `id`, retries) the lesson's upload. Ignored while the lesson already has one in progress. */
export function startTransfer({ academyId, lessonId, file, parent, id }: { academyId: string; lessonId: string; file: File; parent?: ContentItem; id?: string }) {
  const key = transferKey(academyId, lessonId);
  if (transfers.get(key)?.status === "uploading") return;
  const kind = isVideo(file) ? "video" : "document";
  const assetId = id ?? (kind === "video" ? resumable()[fileKey(lessonId, file)]?.assetId : undefined) ?? newUuid();
  const transfer: Transfer = { key, academyId, lessonId, id: assetId, file, parent, status: "uploading", progress: 0, error: "" };
  if (kind === "document" && (!DOCUMENT_TYPES.includes(file.type) || file.size > MAX_DOCUMENT_BYTES)) { put(key, { ...transfer, status: "failed", error: "Choose a video up to 2 GB, or a PDF, document, presentation or image up to 25 MB." }); return; }
  if (kind === "video" && file.size > MAX_VIDEO_BYTES) { put(key, { ...transfer, status: "failed", error: "Choose a video up to 2 GB." }); return; }
  put(key, transfer);
  void run(transfer, kind);
}

async function run(transfer: Transfer, kind: "video" | "document") {
  const { key, academyId, lessonId, id, file } = transfer;
  const scope = browserScopeGeneration();
  const stale = () => browserScopeGeneration() !== scope;
  try {
    const ticket = unwrapContent(await beginUpload({ academyId, lessonId, assetId: id, name: file.name, mime: file.type, size: file.size, kind }));
    if (stale()) throw new Error("Upload cancelled.");
    if (kind === "document") {
      const result = await createClient().storage.from("content-documents").upload(ticket.path!, file, { contentType: file.type, upsert: false });
      if (result.error && !result.error.message.toLowerCase().includes("already exists")) throw new Error("Document upload failed. Retry the upload.");
      unwrapContent(await finishDocument(academyId, id));
    } else if (ticket.upload && !import.meta.env.SSR) {
      const target = ticket.upload;
      remember(lessonId, file, id);
      const { Upload: TusUpload } = await import("tus-js-client");
      // Resumable TUS straight to the provider; a retry continues the same video's partial upload.
      await new Promise<void>((resolve, reject) => {
        const tus = new TusUpload(file, {
          endpoint: target.endpoint, headers: target.headers, chunkSize: 50 * 1024 * 1024,
          retryDelays: [0, 3000, 5000, 10000, 20000, 60000],
          metadata: { filetype: file.type, title: id },
          fingerprint: async () => ["edra-video", target.headers.VideoId, file.size, file.lastModified].join(":"),
          removeFingerprintOnSuccess: true,
          onProgress: (sent, total) => {
            // Signing out or switching accounts stops uploads started under the previous session.
            if (stale()) { void tus.abort(); reject(new Error("Upload cancelled.")); return; }
            if (total) progress(transfer, Math.min(99, Math.round(sent / total * 100)));
          },
          onSuccess: () => resolve(),
          onError: () => reject(new Error("Video upload failed. Retry the upload.")),
        });
        running.set(key, tus);
        tus.findPreviousUploads().then(previous => { if (previous[0]) tus.resumeFromPreviousUpload(previous[0]); tus.start(); }, () => tus.start());
      }).finally(() => running.delete(key));
    }
    remember(lessonId, file, null);
    if (transfers.get(key)?.id !== id) return;
    const item: ContentItem = { id: newUuid(), kind: kind === "video" ? "explanation" : "document", title: file.name, assetId: id };
    const done = { ...transfers.get(key)!, status: "done" as const, progress: 100, item };
    put(key, done);
    if (!deliver(done)) toast.success(`Uploaded ${file.name}`, { id: `upload:${key}`, duration: 6000 });
  } catch (e) {
    const error = e instanceof Error ? e.message : "Upload failed. Retry it.";
    if (stale()) { if (transfers.get(key)?.id === id) put(key, null); toast.dismiss(`upload:${key}`); return; }
    patch(key, id, { status: "failed", error });
    if (!receivers.has(key)) toast.error(`Couldn’t upload ${file.name}`, { id: `upload:${key}`, description: error });
  }
}

function progress(transfer: Transfer, value: number) {
  const current = transfers.get(transfer.key);
  if (current?.id !== transfer.id || current.progress === value) return;
  patch(transfer.key, transfer.id, { progress: value });
}

/** Test seam: forgets every transfer and receiver. */
export function resetTransfers() {
  for (const tus of running.values()) void tus.abort();
  running.clear(); receivers.clear(); transfers.clear(); guardUnload(); notify();
}
