import "@tanstack/react-start/server-only";

import { createClient } from "@supabase/supabase-js";

import { publicEnv } from "@/lib/env/public";
import type { Database } from "@/lib/supabase/database.types";

import type { StudentEntryReference } from "./link";

/**
 * The credential-free invitation preview: only the academy's display identity and its open year, so a
 * signed-in or signed-out student can recognise where a scanned or pasted link leads before resolution. It never reveals
 * academy ids, enrollment availability, records, groups or whether the caller has an account. Tables
 * have no client grants, so the server reads these few columns with the service role after the token
 * check; a revoked or replaced link no longer matches any row.
 */
type ServiceDb = ReturnType<typeof createClient<Database>>;
function serviceDb(): ServiceDb | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return key ? createClient<Database>(publicEnv.supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}

export type PublicEntryPreview =
  | { result: "invalid" }
  | { result: "unavailable" }
  | {
    result: "valid";
    kind: StudentEntryReference["kind"];
    academy: { name: string; icon: string; bannerArtwork: string; bannerColor: string | null };
    year: { startYear: number } | null;
  };

export async function previewStudentEntry(entry: StudentEntryReference, db: ServiceDb | null = serviceDb()): Promise<PublicEntryPreview> {
  if (!db) return { result: "unavailable" };
  const link = entry.kind === "invite"
    ? await db.from("student_enrollment_settings").select("academy_id").eq("invite_token", entry.token).maybeSingle()
    : await db.from("student_booking_links").select("academy_id").eq("token", entry.token).maybeSingle();
  if (link.error) return { result: "unavailable" };
  if (!link.data?.academy_id) return { result: "invalid" };
  const [academy, year] = await Promise.all([
    db.from("academies").select("name, icon, banner_artwork, banner_color").eq("id", link.data.academy_id).maybeSingle(),
    db.from("academic_years").select("start_year").eq("academy_id", link.data.academy_id).is("closed_at", null).maybeSingle(),
  ]);
  if (academy.error || year.error) return { result: "unavailable" };
  if (!academy.data) return { result: "invalid" };
  return {
    result: "valid",
    kind: entry.kind,
    academy: { name: academy.data.name, icon: academy.data.icon, bannerArtwork: academy.data.banner_artwork, bannerColor: academy.data.banner_color },
    year: year.data ? { startYear: year.data.start_year } : null,
  };
}
