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
  const images = files.filter((file) => file.mime.startsWith("image/"));
  if (images.length === 0) return {} as Record<string, FileThumbnail>;
  const storage = admin.storage.from(bucket);
  const browserImages = images.filter((file) => BROWSER_IMAGES.has(file.mime));
  const [thumbnails, originalsBatch] = await Promise.all([
    Promise.all(images.map((file) => storage.createSignedUrl(file.path, seconds, { transform: { width: 480, height: 320, resize: "cover", quality: 70 } }))),
    browserImages.length === 1
      ? storage.createSignedUrl(browserImages[0]!.path, seconds).then(({ data }) => new Map(data?.signedUrl ? [[browserImages[0]!.path, data.signedUrl]] : []))
      : browserImages.length > 1
        ? storage.createSignedUrls(browserImages.map((file) => file.path), seconds).then(({ data }) => new Map((data ?? []).flatMap((item) => item.path && item.signedUrl ? [[item.path, item.signedUrl]] : [])))
        : Promise.resolve(new Map<string, string>()),
  ]);
  return Object.fromEntries(images.map((file, index) => [
    file.id,
    { thumbnail: thumbnails[index]?.data?.signedUrl ?? null, original: originalsBatch.get(file.path) ?? null },
  ])) as Record<string, FileThumbnail>;
}
