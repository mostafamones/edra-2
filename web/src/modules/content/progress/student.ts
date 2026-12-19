import "@tanstack/react-start/server-only";
import { z } from "zod";
import type { Authority } from "@/lib/supabase/authority";
import { muxRequest, type MuxAsset } from "@/lib/video/mux";
import { learningError } from "../access/types";
import { withLearningCode } from "../access/student";
import { mediaAdmin } from "../media";
import { checkpointSchema, progressSessionSchema, savedProgressSchema, startProgressInput } from "./types";

/**
 * Playback progress shared by the cookie portal and the student bearer API, run as the given caller. Starting
 * applies the same live checks as playback authorization (access, answer qualification, required order) and
 * opens a new progress session; it never returns provider identifiers.
 */
export async function startLearningProgress(value: unknown, caller: Authority) {
  const input = startProgressInput.parse(value);
  const response = await caller.db.rpc("start_my_content_progress", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_item_id: input.itemId });
  learningError(response.error);
  const session = z.object({ sessionId: z.guid(), assetId: z.guid(), providerAssetId: z.string().nullable(), youtubeId: z.string().nullable().optional(), durationSeconds: z.number().positive().nullable(), positionSeconds: z.number().nonnegative() }).parse(response.data);
  // Backfill older videos only after the database authorized this exact published item.
  if (session.durationSeconds === null && !session.youtubeId) {
    if (!session.providerAssetId) throw Object.assign(new Error("Playback progress is unavailable for this video."), { code: "progress_unavailable" });
    let duration: number;
    try {
      const asset = await muxRequest<MuxAsset>(`video/v1/assets/${encodeURIComponent(session.providerAssetId)}`);
      duration = z.number().finite().positive().max(43200).parse(asset.duration);
    } catch (cause) {
      throw withLearningCode(cause, "provider_unavailable");
    }
    let saved: { error: unknown };
    try {
      saved = await mediaAdmin().from("content_assets").update({ duration_seconds: duration })
        .eq("id", session.assetId).eq("provider_asset_id", session.providerAssetId).is("duration_seconds", null);
    } catch (cause) {
      throw withLearningCode(cause, "provider_unavailable");
    }
    if (saved.error) throw Object.assign(new Error("Could not prepare playback progress. Please retry."), { code: "provider_unavailable" });
    session.durationSeconds = duration;
  }
  return progressSessionSchema.parse(session);
}

/**
 * Saves one checkpoint of a progress session. The database unions `ranges` into unique watched coverage, applies
 * only a `sequence` greater than the session's last accepted one (so a retried or late checkpoint changes
 * nothing and still answers the current totals) and moves the resume position only for the latest session.
 */
export async function saveLearningProgress(value: unknown, caller: Authority) {
  const input = checkpointSchema.parse(value);
  const { data, error } = await caller.db.rpc("save_my_content_progress", { p_academy_id: input.academyId, p_lesson_id: input.lessonId,
    p_session_id: input.sessionId, p_sequence: input.sequence, p_position: input.position, p_ranges: input.ranges });
  learningError(error);
  return savedProgressSchema.parse(data);
}
