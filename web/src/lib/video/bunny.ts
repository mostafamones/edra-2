import "@tanstack/react-start/server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Bunny Stream adapter. Domain code sees Edra states, signed URLs and normalized errors only: provider keys,
 * library ids, signatures and raw provider messages stay here. One Bunny video GUID is both the upload target
 * (TUS) and the playback identity.
 */

const API = "https://video.bunnycdn.com";
export const TUS_ENDPOINT = `${API}/tusupload`;
/** Bunny requires at least one hour; long enough for a 2 GB upload on a slow link. */
const UPLOAD_SECONDS = 4 * 60 * 60;
/**
 * Playback credential lifetime, never past the caller's access deadline. Directory tokens are checked on every
 * HLS segment, so players renew before expiry and swap the new token in (the web player rewrites segment URLs).
 */
export const PLAYBACK_SECONDS = 15 * 60;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const VIDEO_NOT_CONFIGURED = "Video uploads are not configured. Ask a manager to check Bunny Stream setup.";
export const VIDEO_UNAVAILABLE = "The video provider is unavailable. Please retry.";

export class VideoProviderError extends Error {
  constructor(readonly status: number, message = VIDEO_UNAVAILABLE) { super(message); }
}

function library() {
  const id = process.env.BUNNY_STREAM_LIBRARY_ID?.trim(), key = process.env.BUNNY_STREAM_API_KEY?.trim();
  if (!id || !/^\d+$/.test(id) || !key) throw new Error(VIDEO_NOT_CONFIGURED);
  return { id, key };
}

function videoPath(guid: string) {
  if (!GUID.test(guid)) throw new VideoProviderError(400);
  return `videos/${guid}`;
}

async function streamRequest<T>(path: string, method = "GET", body?: object): Promise<T> {
  const { id, key } = library();
  let response: Response;
  try {
    response = await fetch(`${API}/library/${id}/${path}`, {
      method, cache: "no-store", signal: AbortSignal.timeout(20000),
      headers: { AccessKey: key, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch { throw new VideoProviderError(503); }
  // A rejected library key is a setup problem a retry cannot fix.
  if (response.status === 401 || response.status === 403) throw new VideoProviderError(response.status, VIDEO_NOT_CONFIGURED);
  if (!response.ok) throw new VideoProviderError(response.status);
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** The fields Edra reads from a Bunny video object. `length` is whole seconds. */
export type ProviderVideo = { guid: string; status: number; length?: number | null };
export type VideoProcessing = { status: "uploading" | "processing" | "ready" | "failed"; durationSeconds: number | null };

/**
 * Bunny `VideoModelStatus`: 0 Created, 1 Uploaded, 2 Processing, 3 Transcoding, 4 Finished, 5 Error,
 * 6 UploadFailed, 7 JitSegmenting, 8 JitPlaylistsCreated. A missing video (deleted or never created) is failed.
 */
export function videoProcessing(video: ProviderVideo | null): VideoProcessing {
  if (!video) return { status: "failed", durationSeconds: null };
  const length = typeof video.length === "number" && Number.isFinite(video.length) && video.length > 0 && video.length <= 43200 ? video.length : null;
  const status = video.status === 4 || video.status === 8 ? "ready"
    : video.status === 5 || video.status === 6 ? "failed"
    : video.status === 0 ? "uploading" : "processing";
  return { status, durationSeconds: length };
}

/** Creates the provider video an upload will fill. The title is the Edra asset id so no file names leave Edra. */
export async function createVideo(assetId: string) {
  const video = await streamRequest<ProviderVideo>("videos", "POST", { title: assetId });
  if (!video || typeof video.guid !== "string" || !GUID.test(video.guid)) throw new VideoProviderError(502);
  return video.guid;
}

/** The current provider video, or null once it no longer exists. */
export async function readVideo(guid: string): Promise<ProviderVideo | null> {
  try { return await streamRequest<ProviderVideo>(videoPath(guid)); }
  catch (e) { if (e instanceof VideoProviderError && e.status === 404) return null; throw e; }
}

/** Idempotent: an already deleted video counts as deleted. Deleting the video also refuses any late TUS upload to it. */
export async function deleteVideo(guid: string | null) {
  if (!guid) return;
  try { await streamRequest<void>(videoPath(guid), "DELETE"); }
  catch (e) { if (!(e instanceof VideoProviderError && e.status === 404)) throw e; }
}

export type UploadTicket = {
  endpoint: string;
  headers: { AuthorizationSignature: string; AuthorizationExpire: string; VideoId: string; LibraryId: string };
  expiresAt: number;
};

/** Presigned TUS credentials for one video: SHA256(library_id + api_key + expiration_time + video_id), hex. */
export function uploadTicket(guid: string, now = Date.now()): UploadTicket {
  const { id, key } = library();
  videoPath(guid);
  const expires = Math.floor(now / 1000) + UPLOAD_SECONDS;
  const signature = createHash("sha256").update(`${id}${key}${expires}${guid}`).digest("hex");
  return { endpoint: TUS_ENDPOINT, headers: { AuthorizationSignature: signature, AuthorizationExpire: String(expires), VideoId: guid, LibraryId: id }, expiresAt: expires };
}

export type PlaybackUrls = { streamUrl: string; thumbnailUrl: string; expires: number };

/**
 * Signed HLS and poster URLs for one video. Uses a Bunny CDN directory token (HS256) scoped to `/{guid}/`.
 * Query-token URLs are used because this library's CDN rejects the path-token form. Expires at the earlier of
 * `PLAYBACK_SECONDS` and `expiresBefore`.
 */
export function playbackUrls(guid: string, expiresBefore?: number, now = Date.now()): PlaybackUrls {
  const host = process.env.BUNNY_STREAM_CDN_HOSTNAME?.trim(), key = process.env.BUNNY_STREAM_TOKEN_KEY?.trim();
  if (!host || !/^[a-z0-9.-]+$/i.test(host) || !key) throw new Error("Protected video playback is not configured.");
  videoPath(guid);
  const issued = Math.floor(now / 1000);
  const expires = Math.min(issued + PLAYBACK_SECONDS, expiresBefore ?? Infinity);
  if (!Number.isFinite(expires) || expires <= issued) throw new Error("Playback access has expired.");
  const token = directoryToken(key, `/${guid}/`, expires);
  const query = `token=${encodeURIComponent(token)}&token_path=${encodeURIComponent(`/${guid}/`)}&expires=${expires}`;
  const prefix = `https://${host}/${guid}`;
  return { streamUrl: `${prefix}/playlist.m3u8?${query}`, thumbnailUrl: `${prefix}/thumbnail.jpg?${query}`, expires };
}

/** Bunny's reference algorithm: HMAC-SHA256(key, path + expires + sorted signed params), base64url, `HS256-` prefix. */
function directoryToken(key: string, path: string, expires: number) {
  const digest = createHmac("sha256", key).update(path).update(String(expires)).update(`token_path=${path}`).digest("base64url");
  return `HS256-${digest}`;
}

/** Bunny Stream webhook v1: lowercase hex HMAC-SHA256 of the exact raw body, keyed with the library's read-only API key. */
export function validVideoWebhook(body: string, headers: Headers, key: string) {
  if (!key) return false;
  if (headers.get("x-bunnystream-signature-version") !== "v1" || headers.get("x-bunnystream-signature-algorithm")?.toLowerCase() !== "hmac-sha256") return false;
  const signature = headers.get("x-bunnystream-signature") ?? "";
  if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
  return timingSafeEqual(createHmac("sha256", key).update(body).digest(), Buffer.from(signature, "hex"));
}

/** The configured library id, for rejecting callbacks about other libraries. */
export const configuredLibraryId = () => process.env.BUNNY_STREAM_LIBRARY_ID?.trim() ?? "";
