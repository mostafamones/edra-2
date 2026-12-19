import "@tanstack/react-start/server-only";
import { z } from "zod";
import type { Authority } from "@/lib/supabase/authority";
import { createVideoUpload, deleteVideo, muxRequest, type MuxUpload } from "@/lib/video/mux";
import { contentCaller, contentError } from "./data";
import { mediaAdmin, synchronizeVideo } from "./media";
import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES } from "./types";

const uploadSchema = z.object({ academyId: z.guid(), lessonId: z.guid(), assetId: z.guid(), name: z.string().min(1).max(250), mime: z.string().max(150), size: z.number().int().positive().max(2 * 1024 ** 3), kind: z.enum(["video", "document"]) });
/**
 * Registers (or resumes) one lesson upload and returns where the bytes go: a Mux direct-upload URL for a video, or the
 * private storage path for a document. Shared by the web action and the bearer API; `origin` is the Mux CORS origin.
 */
export async function startUpload(value: unknown, origin: string | null, authority?: Authority | null) {
  const input = uploadSchema.parse(value);
  if (input.kind === "document" && (!DOCUMENT_TYPES.includes(input.mime) || input.size > MAX_DOCUMENT_BYTES)) throw new Error("Choose a supported document up to 25 MB.");
  if (input.kind === "video" && !input.mime.startsWith("video/")) throw new Error("Choose a video file.");
  const { db } = await contentCaller(input.academyId, authority);
  const { error } = await db.rpc("register_content_asset", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_id: input.assetId, p_kind: input.kind, p_name: input.name, p_mime: input.mime }); contentError(error);
  const { data: asset, error: readError } = await db.from("content_assets").select("*").eq("id", input.assetId).eq("academy_id", input.academyId).single(); contentError(readError);
  if (!asset) throw new Error("Upload unavailable.");
  if (asset.deletion_token) throw new Error("This upload is being deleted.");
  if (input.kind === "document") return { assetId: asset.id, path: asset.storage_path!, url: null };
  if (asset.provider_upload_id) {
    const upload = await muxRequest<MuxUpload>(`video/v1/uploads/${encodeURIComponent(asset.provider_upload_id)}`);
    // A lost response after PUT must not upload the same bytes again. Poll the
    // already accepted asset; expired/failed tickets get a fresh authorized URL.
    if (asset.status === "ready" || (upload.status === "asset_created" && asset.status !== "failed")) return { assetId: asset.id, path: null, url: null };
    if (upload.status === "waiting") return { assetId: asset.id, path: null, url: upload.url };
  }
  if (!origin) throw new Error("The staff app origin is not configured.");
  const upload = await createVideoUpload(asset.id, new URL(origin).origin);
  // Recheck live membership/ownership after the external call; registration is idempotent.
  const recheck = await db.rpc("register_content_asset", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_id: input.assetId, p_kind: input.kind, p_name: input.name, p_mime: input.mime });
  if (recheck.error) { await deleteVideo(null, upload.id); contentError(recheck.error); }
  const admin = mediaAdmin();
  let binding = admin.from("content_assets").update({ provider_upload_id: upload.id, provider_asset_id: null, playback_id: null, status: "uploading" }).eq("id", asset.id).eq("academy_id", input.academyId).neq("status", "ready").is("deletion_token", null);
  binding = asset.provider_upload_id ? binding.eq("provider_upload_id", asset.provider_upload_id) : binding.is("provider_upload_id", null);
  const saved = await binding.select("id"); contentError(saved.error);
  // A parallel retry may have already registered another ticket. Use the bound
  // winner so uploaded bytes always match the provider ID that processing polls.
  if (!saved.data?.length) {
    await deleteVideo(null, upload.id);
    const winner = await db.from("content_assets").select("provider_upload_id").eq("id", asset.id).eq("academy_id", input.academyId).is("deletion_token", null).single(); contentError(winner.error);
    if (!winner.data?.provider_upload_id) throw new Error("Upload unavailable. Retry it.");
    const bound = await muxRequest<MuxUpload>(`video/v1/uploads/${encodeURIComponent(winner.data.provider_upload_id)}`);
    return { assetId: asset.id, path: null, url: bound.status === "asset_created" ? null : bound.url };
  }
  return { assetId: asset.id, path: null, url: upload.url };
}
/** Marks an uploaded document ready once its object exists. */
export async function completeDocument(academyId: string, assetId: string, authority?: Authority | null) {
  z.guid().parse(assetId); const { db } = await contentCaller(academyId, authority);
  const { error } = await db.rpc("complete_content_document", { p_academy_id: academyId, p_asset_id: assetId }); contentError(error);
}
/** An asset's processing state, synchronizing a pending video with its provider (`deleting` while a deletion runs). */
export async function videoState(academyId: string, assetId: string, authority?: Authority | null) {
  z.guid().parse(assetId); const { db } = await contentCaller(academyId, authority);
  const { data, error } = await db.from("content_assets").select("id,provider_upload_id,status,deletion_token").eq("academy_id", academyId).eq("id", assetId).single(); contentError(error);
  if (data?.deletion_token) return "deleting";
  if (!data?.provider_upload_id) return data?.status ?? "uploading";
  if (data.status === "ready" || data.status === "failed") return data.status;
  return synchronizeVideo(data.id, data.provider_upload_id);
}
