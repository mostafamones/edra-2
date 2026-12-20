import "@tanstack/react-start/server-only";
import { z } from "zod";
import { deleteVideo, playbackUrls } from "@/lib/video/bunny";
import { contentCaller, contentError, contentResult } from "./data";
import { mediaAdmin } from "./media";
import { completeDocument, startUpload, videoState } from "./uploads.server";

export async function beginUpload(value: unknown) {
  return contentResult(() => startUpload(value));
}
export async function finishDocument(academyId: string, assetId: string) {
  return contentResult(() => completeDocument(academyId, assetId));
}
export async function refreshVideo(academyId: string, assetId: string) {
  return contentResult(() => videoState(academyId, assetId));
}
/** Staff-only preview. Student playback must use annual student/access authority, not this action. */
export async function previewAsset(academyId: string, assetId: string) {
  return contentResult(async () => {
  z.guid().parse(assetId); const { db } = await contentCaller(academyId);
  const { data, error } = await db.from("content_assets").select("*").eq("academy_id", academyId).eq("id", assetId).single(); contentError(error);
  if (!data || data.status !== "ready" || data.deletion_token) throw new Error("This material is not available for preview.");
  if (data.kind === "video" && data.youtube_id) return { kind: "youtube" as const, youtubeId: data.youtube_id };
  if (data.kind === "video" && data.playback_id) return { kind: "video" as const, ...playbackUrls(data.playback_id) };
  if (data.kind === "video" && data.placeholder) return { kind: "placeholder" as const };
  if (!data.storage_path) throw new Error("Document unavailable.");
  const signed = await db.storage.from("content-documents").createSignedUrl(data.storage_path, 120);
  contentError(signed.error);
  return { kind: "document" as const, url: signed.data!.signedUrl };
  });
}
export async function permanentlyDeleteVideo(academyId: string, assetId: string) {
  return contentResult(async () => {
    z.guid().parse(assetId);
    const { db } = await contentCaller(academyId);
    const reservation = await db.rpc("request_content_video_deletion", { p_academy_id: academyId, p_asset_id: assetId }); contentError(reservation.error);
    const admin = mediaAdmin();
    const asset = await admin.from("content_assets").select("provider_asset_id").eq("academy_id", academyId).eq("id", assetId).eq("deletion_token", reservation.data!).maybeSingle(); contentError(asset.error);
    if (!asset.data) return;
    await deleteVideo(asset.data.provider_asset_id);
    const completed = await admin.rpc("complete_content_video_deletion", { p_academy_id: academyId, p_asset_id: assetId, p_token: reservation.data! }); contentError(completed.error);
  });
}
