// Links existing authored assessment questions to the question bank (migration 20261213120000).
// Repeatable and non-destructive: it only records image digests and inserts bank entries and links;
// assessment questions, choices, work and results are never changed.
//
// Usage (from web/): node --env-file=.env.local scripts/question-bank-backfill.mjs [--dry-run]
// Needs VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the intended target.
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const url = process.env.VITE_SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Set VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(2);
}
const dryRun = process.argv.includes("--dry-run");
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function pending() {
  const { data, error } = await db.rpc("question_bank_backfill_pending");
  if (error) throw new Error(`Couldn’t read pending questions: ${error.message}`);
  return data;
}

const before = await pending();
const images = new Map();
for (const row of before) for (const id of row.image_ids ?? []) images.set(`${row.academy_id}/${id}`, { academy: row.academy_id, id });
console.log(`${before.length} unlinked authored questions; ${images.size} images need a digest.`);
if (dryRun) process.exit(0);

const unreadable = [];
const byAcademy = new Map();
for (const { academy, id } of images.values()) {
  const { data, error } = await db.storage.from("assignment-images").download(`${academy}/${id}`);
  if (error || !data) { unreadable.push(`${academy}/${id}`); continue; }
  const sha256 = createHash("sha256").update(Buffer.from(await data.arrayBuffer())).digest("hex");
  byAcademy.set(academy, [...(byAcademy.get(academy) ?? []), { id, sha256 }]);
}
for (const [academy, digests] of byAcademy) {
  for (let start = 0; start < digests.length; start += 500) {
    const { error } = await db.rpc("record_question_image_digests", { p_academy_id: academy, p_digests: digests.slice(start, start + 500) });
    if (error) throw new Error(`Couldn’t record digests for ${academy}: ${error.message}`);
  }
}
const { data: remaining, error } = await db.rpc("backfill_question_bank_links");
if (error) throw new Error(`Backfill failed: ${error.message}`);
console.log(`Linked ${before.length - remaining} questions; ${remaining} remain unlinked.`);
if (unreadable.length) console.log(`Images that couldn’t be read (their questions stay unlinked):\n${unreadable.join("\n")}`);
if (remaining) console.table((await pending()).map(({ assessment_type, assessment_id, question_id, reason }) => ({ assessment_type, assessment_id, question_id, reason })));
