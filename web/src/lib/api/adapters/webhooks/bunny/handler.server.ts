import "@tanstack/react-start/server-only";
import { configuredLibraryId, validVideoWebhook } from "@/lib/video/bunny";
import { synchronizeProviderVideo } from "@/modules/content/server";

/**
 * Bunny Stream processing callbacks. The signature covers only the raw body and Bunny defines no replay window,
 * so an event is only a hint: synchronization rereads the provider and applies the current state idempotently.
 */
export async function POST(request: Request) {
  const key = process.env.BUNNY_STREAM_READONLY_API_KEY?.trim();
  if (!key) return new Response("Not configured", { status: 503 });
  if (Number(request.headers.get("content-length") ?? 0) > 1024 * 1024) return new Response(null, { status: 413 });
  const body = await request.text();
  if (body.length > 1024 * 1024 || !validVideoWebhook(body, request.headers, key)) return new Response(null, { status: 401 });
  try {
    const event = JSON.parse(body) as { VideoLibraryId?: unknown; VideoGuid?: unknown; IsLiveStreamWebhook?: unknown };
    if (event.IsLiveStreamWebhook === true || String(event.VideoLibraryId ?? "") !== configuredLibraryId()) return new Response(null, { status: 204 });
    if (typeof event.VideoGuid === "string" && event.VideoGuid) await synchronizeProviderVideo(event.VideoGuid);
    return new Response(null, { status: 204 });
  } catch { return new Response(null, { status: 503 }); }
}
