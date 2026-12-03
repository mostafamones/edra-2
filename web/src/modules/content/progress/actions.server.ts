import "@tanstack/react-start/server-only";
import { z } from "zod";
import { setTelemetryAcademyId, setTelemetryRouteGroup } from "@/lib/server/request";
import { contentResult } from "../data";
import { learningCaller } from "../access/data";
import { learningError } from "../access/types";
import { mediaAdmin } from "../media";
import { muxRequest, type MuxAsset } from "@/lib/video/mux";
import { checkpointSchema, progressSessionSchema, savedProgressSchema, startProgressInput } from "./types";

export async function startVideoProgress(value: unknown) {
  setTelemetryRouteGroup("learning.progress.start");
  return contentResult(async () => {
    const input = startProgressInput.parse(value);
    const { db } = await learningCaller();
    const response = await db.rpc("start_my_content_progress", { p_academy_id: input.academyId, p_unit_id: input.unitId, p_item_id: input.itemId });
    learningError(response.error);
    setTelemetryAcademyId(input.academyId);
    const session = z.object({ sessionId: z.guid(), assetId: z.guid(), providerAssetId: z.string().nullable(), youtubeId: z.string().nullable().optional(), durationSeconds: z.number().positive().nullable(), positionSeconds: z.number().nonnegative() }).parse(response.data);
    // Backfill older videos only after the database authorized this exact published item.
    if (session.durationSeconds === null && !session.youtubeId) {
      if (!session.providerAssetId) throw new Error("Playback progress is unavailable for this video.");
      const asset = await muxRequest<MuxAsset>(`video/v1/assets/${encodeURIComponent(session.providerAssetId)}`);
      const duration = z.number().finite().positive().max(43200).parse(asset.duration);
      const { error } = await mediaAdmin().from("content_assets").update({ duration_seconds: duration })
        .eq("id", session.assetId).eq("provider_asset_id", session.providerAssetId).is("duration_seconds", null);
      if (error) throw new Error("Could not prepare playback progress. Please retry.", { cause: error });
      session.durationSeconds = duration;
    }
    return progressSessionSchema.parse(session);
  });
}

export async function saveVideoProgress(value: unknown) {
  setTelemetryRouteGroup("learning.progress.save");
  return contentResult(async () => {
    const input = checkpointSchema.parse(value);
    const { db } = await learningCaller();
    const { data, error } = await db.rpc("save_my_content_progress", { p_academy_id: input.academyId, p_unit_id: input.unitId,
      p_session_id: input.sessionId, p_sequence: input.sequence, p_position: input.position, p_ranges: input.ranges, p_played_seconds: input.playedSeconds });
    learningError(error);
    setTelemetryAcademyId(input.academyId);
    return savedProgressSchema.parse(data);
  });
}
