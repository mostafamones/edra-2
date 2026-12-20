import "@tanstack/react-start/server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { FileThumbnail } from "@/components/shared/assessment/files";
import type { Database } from "@/lib/supabase/database.types";

const BROWSER_IMAGES = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * Signs preview URLs for files the caller has already been authorized to see. `thumbnail` is a resized
 * Storage transform, which also converts HEIC; it fails where image transformation is unavailable, so
 * browser image types also get `original`. Non-images get nothing.
 */
export async function signThumbnails(admin: SupabaseClient<Database>, bucket: string, files: { id: string; path: string; mime: string }[], seconds: number) {
  const storage = admin.storage.from(bucket);
  const entries = await Promise.all(files.filter((file) => file.mime.startsWith("image/")).map(async (file) => {
    const [thumbnail, original] = await Promise.all([
      storage.createSignedUrl(file.path, seconds, { transform: { width: 480, height: 320, resize: "cover", quality: 70 } }),
      BROWSER_IMAGES.has(file.mime) ? storage.createSignedUrl(file.path, seconds) : null,
    ]);
    return [file.id, { thumbnail: thumbnail.data?.signedUrl ?? null, original: original?.data?.signedUrl ?? null }] as const;
  }));
  return Object.fromEntries(entries) as Record<string, FileThumbnail>;
}
