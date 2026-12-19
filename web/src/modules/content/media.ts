import "@tanstack/react-start/server-only";

import { publicEnv } from "@/lib/env/public";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { readVideo, videoProcessing } from "@/lib/video/bunny";

/** Provider callbacks only; callers must establish staff authority or verify a provider signature. */
export function mediaAdmin() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Video processing is not configured. Ask a manager to check the server credentials.");
  return createClient<Database>(publicEnv.supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
/** The caller verifies the raw provider signature before invoking this service. */
export async function synchronizeProviderVideo(providerId: string) {
  const { data, error } = await mediaAdmin().from("content_assets").select("id,provider_asset_id").eq("provider_asset_id", providerId).is("deletion_token", null).maybeSingle();
  if (error) throw new Error("Could not read video processing status.");
  if (data) await synchronizeVideo(data.id, providerId);
}
/** Rereads the provider video and records its state; a ready video becomes playable through `playback_id`. */
export async function synchronizeVideo(localAssetId: string, providerId: string) {
  const { status, durationSeconds } = videoProcessing(await readVideo(providerId));
  const { error } = await mediaAdmin().from("content_assets").update({ status, playback_id: status === "ready" ? providerId : null,
    ...(durationSeconds !== null ? { duration_seconds: durationSeconds } : {}) })
    .eq("id", localAssetId).eq("provider_asset_id", providerId).neq("status", "ready").is("deletion_token", null);
  if (error) throw new Error("Could not save video processing status.");
  return status;
}
