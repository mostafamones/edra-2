import "@tanstack/react-start/server-only";
import { z } from "zod";
import type { Authority } from "@/lib/supabase/authority";
import { createVideo, deleteVideo, readVideo, uploadTicket, videoProcessing, type UploadTicket } from "@/lib/video/bunny";
import { contentCaller, contentError } from "./data";
import { mediaAdmin, synchronizeVideo } from "./media";
import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES } from "./types";

const uploadSchema = z.object({ academyId: z.guid(), lessonId: z.guid(), assetId: z.guid(), name: z.string().min(1).max(250), mime: z.string().max(150), size: z.number().int().positive().max(2 * 1024 ** 3), kind: z.enum(["video", "document"]) });
export type StartedUpload = { assetId: string; path: string | null; upload: UploadTicket | null };

/** Presigned TUS credentials while the provider still waits for bytes; null once it already has them. */
async function ticketFor(providerId: string): Promise<UploadTicket | null | "replace"> {
  const { status } = videoProcessing(await readVideo(providerId));
  if (status === "uploading") return uploadTicket(providerId);
  return status === "failed" ? "replace" : null;
}

/**
 * Registers (or resumes) one lesson upload and returns where the bytes go: presigned Bunny Stream TUS
 * credentials for a video, or the private storage path for a document. Shared by the web action and the bearer API.
 */
export async function startUpload(value: unknown, authority?: Authority | null): Promise<StartedUpload> {
  const input = uploadSchema.parse(value);
  if (input.kind === "document" && (!DOCUMENT_TYPES.includes(input.mime) || input.size > MAX_DOCUMENT_BYTES)) throw new Error("Choose a supported document up to 25 MB.");
  if (input.kind === "video" && !input.mime.startsWith("video/")) throw new Error("Choose a video file.");
  const register = { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_id: input.assetId, p_kind: input.kind, p_name: input.name, p_mime: input.mime };
  const { db } = await contentCaller(input.academyId, authority);
  const { error } = await db.rpc("register_content_asset", register); contentError(error);
  const { data: asset, error: readError } = await db.from("content_assets").select("*").eq("id", input.assetId).eq("academy_id", input.academyId).single(); contentError(readError);
  if (!asset) throw new Error("Upload unavailable.");
  if (asset.deletion_token) throw new Error("This upload is being deleted.");
  if (input.kind === "document") return { assetId: asset.id, path: asset.storage_path!, upload: null };
  if (asset.status === "ready") return { assetId: asset.id, path: null, upload: null };
  if (asset.provider_asset_id && asset.status !== "failed") {
    // A lost response after the upload must not send the same bytes again: poll the accepted video instead.
    const ticket = await ticketFor(asset.provider_asset_id);
    if (ticket !== "replace") return { assetId: asset.id, path: null, upload: ticket };
  }
  const providerId = await createVideo(asset.id);
  // Recheck live membership/ownership after the external call; registration is idempotent.
  const recheck = await db.rpc("register_content_asset", register);
  if (recheck.error) { await deleteVideo(providerId); contentError(recheck.error); }
  let binding = mediaAdmin().from("content_assets").update({ provider_asset_id: providerId, playback_id: null, duration_seconds: null, status: "uploading" })
    .eq("id", asset.id).eq("academy_id", input.academyId).neq("status", "ready").is("deletion_token", null);
  binding = asset.provider_asset_id ? binding.eq("provider_asset_id", asset.provider_asset_id) : binding.is("provider_asset_id", null);
  const saved = await binding.select("id"); contentError(saved.error);
  if (!saved.data?.length) {
    // A parallel retry bound another video first. Use the winner so uploaded bytes match the video processing polls.
    await deleteVideo(providerId);
    const winner = await db.from("content_assets").select("provider_asset_id").eq("id", asset.id).eq("academy_id", input.academyId).is("deletion_token", null).single(); contentError(winner.error);
    if (!winner.data?.provider_asset_id) throw new Error("Upload unavailable. Retry it.");
    const ticket = await ticketFor(winner.data.provider_asset_id);
    if (ticket === "replace") throw new Error("Upload unavailable. Retry it.");
    return { assetId: asset.id, path: null, upload: ticket };
  }
  // The replaced failed video is no longer referenced; a leftover is harmless, so cleanup is best effort.
  if (asset.provider_asset_id) await deleteVideo(asset.provider_asset_id).catch(() => undefined);
  return { assetId: asset.id, path: null, upload: uploadTicket(providerId) };
}
/** Marks an uploaded document ready once its object exists. */
export async function completeDocument(academyId: string, assetId: string, authority?: Authority | null) {
  z.guid().parse(assetId); const { db } = await contentCaller(academyId, authority);
  const { error } = await db.rpc("complete_content_document", { p_academy_id: academyId, p_asset_id: assetId }); contentError(error);
}
/** An asset's processing state, synchronizing a pending video with its provider (`deleting` while a deletion runs). */
export async function videoState(academyId: string, assetId: string, authority?: Authority | null) {
  z.guid().parse(assetId); const { db } = await contentCaller(academyId, authority);
  const { data, error } = await db.from("content_assets").select("id,provider_asset_id,status,deletion_token").eq("academy_id", academyId).eq("id", assetId).single(); contentError(error);
  if (data?.deletion_token) return "deleting";
  if (!data?.provider_asset_id) return data?.status ?? "uploading";
  if (data.status === "ready" || data.status === "failed") return data.status;
  return synchronizeVideo(data.id, data.provider_asset_id);
}
