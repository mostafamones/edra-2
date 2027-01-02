
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";
import { newUuid } from "@/lib/uuid";
import { IMAGE_BUCKET, IMAGE_TYPES, imagePath, MAX_IMAGE_BYTES } from "./tokens";

/** Signed URLs last an hour; refetch a little before they expire. */
const URL_SECONDS = 60 * 60;

type Upload = { id: string; done: Promise<boolean> };
type ImagesValue = {
  academyId: string;
  /** Starts uploading a pasted file under a new id; null (with a toast) when the file is not accepted. */
  upload: (file: File) => Upload | null;
  uploading: ReadonlySet<string>;
};

const ImagesContext = createContext<ImagesValue | null>(null);

/** Uploads and reads question images for one academy; RLS limits both to its staff. */
export function ImagesProvider({ academyId, children }: { academyId: string; children: ReactNode }) {
  const [uploading, setUploading] = useState<ReadonlySet<string>>(new Set());

  const upload = useCallback((file: File): Upload | null => {
    if (!IMAGE_TYPES.includes(file.type)) {
      toast.error("Paste a PNG, JPEG, WebP, or GIF image.");
      return null;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error("Images can be up to 5 MB.");
      return null;
    }
    const id = newUuid();
    setUploading((current) => new Set(current).add(id));
    const done = createClient().storage.from(IMAGE_BUCKET)
      .upload(imagePath(academyId, id), file, { contentType: file.type, upsert: false })
      .then(({ error }) => !error, () => false)
      .then((ok) => {
        if (!ok) toast.error("Could not upload the image. Check your connection and try again.");
        setUploading((current) => { const next = new Set(current); next.delete(id); return next; });
        return ok;
      });
    return { id, done };
  }, [academyId]);

  const value = useMemo(() => ({ academyId, upload, uploading }), [academyId, upload, uploading]);
  return <ImagesContext.Provider value={value}>{children}</ImagesContext.Provider>;
}

export function useImages() {
  const value = useContext(ImagesContext);
  if (!value) throw new Error("useImages must be used inside ImagesProvider");
  return value;
}

/**
 * Read-only image URLs from a trusted server resolver, for surfaces without staff Storage access
 * (the student exam). `scope` keys the cache, so URLs never cross accounts or attempts; `resolve`
 * returns the URLs it authorized (an id it leaves out is unavailable). URLs are kept in memory only
 * and requested again once they near `lifetimeSeconds`.
 */
export type ImageSource = { scope: string; lifetimeSeconds: number; resolve: (id: string) => Promise<string> };

const SourceContext = createContext<ImageSource | null>(null);

export function ImageSourceProvider({ source, children }: { source: ImageSource; children: ReactNode }) {
  return <SourceContext.Provider value={source}>{children}</SourceContext.Provider>;
}

type PendingBatch = {
  entries: Map<string, Array<{ resolve: (url: string) => void; reject: (error: unknown) => void }>>;
  scheduled: boolean;
};

const signBatches = new Map<string, PendingBatch>();

function requestSignedImageUrl(academyId: string, id: string): Promise<string> {
  const path = imagePath(academyId, id);
  let batch = signBatches.get(academyId);
  if (!batch) {
    batch = { entries: new Map(), scheduled: false };
    signBatches.set(academyId, batch);
  }
  return new Promise<string>((resolve, reject) => {
    const waiters = batch!.entries.get(path) ?? [];
    waiters.push({ resolve, reject });
    batch!.entries.set(path, waiters);
    if (batch!.scheduled) return;
    batch!.scheduled = true;
    queueMicrotask(() => {
      const entries = batch!.entries;
      signBatches.delete(academyId);
      const paths = [...entries.keys()];
      if (paths.length === 1) {
        const onlyPath = paths[0]!;
        void createClient().storage.from(IMAGE_BUCKET).createSignedUrl(onlyPath, URL_SECONDS).then(({ data, error }) => {
          const list = entries.get(onlyPath)!;
          if (error || !data?.signedUrl) for (const w of list) w.reject(error ?? new Error("Missing signed URL"));
          else for (const w of list) w.resolve(data.signedUrl);
        }, (err) => {
          for (const w of entries.get(onlyPath)!) w.reject(err);
        });
        return;
      }
      void createClient().storage.from(IMAGE_BUCKET).createSignedUrls(paths, URL_SECONDS).then(({ data, error }) => {
        if (error) {
          for (const list of entries.values()) for (const w of list) w.reject(error);
          return;
        }
        const byPath = new Map((data ?? []).map((item) => [item.path, item]));
        for (const [entryPath, list] of entries) {
          const match = byPath.get(entryPath);
          if (match?.signedUrl) for (const w of list) w.resolve(match.signedUrl);
          else for (const w of list) w.reject(new Error(match?.error ?? "Missing signed URL"));
        }
      }, (err) => {
        for (const list of entries.values()) for (const w of list) w.reject(err);
      });
    });
  });
}

/** A short-lived URL for an image, once its upload has finished. */
export function useImageUrl(id: string) {
  const source = useContext(SourceContext);
  const images = useContext(ImagesContext);
  if (!source && !images) throw new Error("useImageUrl must be used inside ImagesProvider or ImageSourceProvider");
  const pending = !source && Boolean(images?.uploading.has(id));
  const query = useQuery(source ? {
    queryKey: ["question-image", "source", source.scope, id],
    staleTime: Math.max(0, source.lifetimeSeconds - 15) * 1000,
    gcTime: source.lifetimeSeconds * 1000,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: () => source.resolve(id),
  } : {
    queryKey: ["question-image", images!.academyId, id],
    enabled: !pending,
    staleTime: (URL_SECONDS - 5 * 60) * 1000,
    queryFn: () => requestSignedImageUrl(images!.academyId, id),
  });
  return { url: query.data, loading: pending || query.isPending, failed: query.isError, retry: () => void query.refetch() };
}
