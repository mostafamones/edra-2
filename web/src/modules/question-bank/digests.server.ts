import "@tanstack/react-start/server-only";

import { createClient } from "@supabase/supabase-js";

import { IMAGE_BUCKET, imageIds, imagePath } from "@/components/shared/assessment/images/tokens";
import { publicEnv } from "@/lib/env/public";
import type { Database } from "@/lib/supabase/database.types";

const MAX_IMAGES = 200;
const DIGEST_CONCURRENCY = 4;

async function mapConcurrent<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await fn(items[index]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function service() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  return createClient<Database>(publicEnv.supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * Records the SHA-256 of every stored question image these texts reference that has no digest yet, so the
 * database can match questions by image content when the save commits. Call only after the caller's
 * academy membership is verified. Stored objects are immutable, so a digest is computed once per image.
 *
 * shortcut: best effort. Without the server credential or on a Storage failure the affected questions stay
 * unlinked (never mislinked) until a later save or backfill_question_bank_links(); upgrade to a hard
 * failure only if unlinked questions must be impossible.
 */
export async function recordImageDigests(academyId: string, texts: readonly string[]): Promise<void> {
  const ids = [...new Set(texts.flatMap(imageIds))].slice(0, MAX_IMAGES);
  if (ids.length === 0) return;
  const db = service();
  if (!db) return;
  try {
    const { data: missing, error } = await db.rpc("missing_question_image_digests", { p_academy_id: academyId, p_image_ids: ids });
    if (error || !missing?.length) return;
    const bucket = db.storage.from(IMAGE_BUCKET);
    const digests = (await mapConcurrent(missing, DIGEST_CONCURRENCY, async (id) => {
      const { data } = await bucket.download(imagePath(academyId, id));
      return data ? { id, sha256: hex(await crypto.subtle.digest("SHA-256", await data.arrayBuffer())) } : null;
    })).filter((entry) => entry !== null);
    if (digests.length) await db.rpc("record_question_image_digests", { p_academy_id: academyId, p_digests: digests });
  } catch {
    // Unlinked, not wrong: see the shortcut above.
  }
}

/** Every prompt, choice and model answer of a draft's parts. */
export const draftTexts = (parts: readonly { questions: readonly { prompt: string; modelAnswer?: string; choices: readonly { label: string }[] }[] }[]) =>
  parts.flatMap((part) => part.questions.flatMap((question) => [question.prompt, question.modelAnswer ?? "", ...question.choices.map((choice) => choice.label)]));
