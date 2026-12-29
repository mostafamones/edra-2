import "@tanstack/react-start/server-only";

import { FALLBACK_ARTWORK, knownArtworkId } from "../../../lib/artwork/schema";
import { createClient } from "../../../lib/supabase/server";
import { isAcademyProfileEditor, type AcademyRole } from "../roles";
import { resolveStaffAcademy } from "../server";
import { ACADEMY_ICON_IDS } from "../validation";
import type { AcademyProfile } from "./validation";

export const PROFILE_COLUMNS = "id, slug, name, icon, subject, phone, whatsapp, facebook_url, instagram_url, tiktok_url, location_url, banner_artwork, banner_color, updated_at";

type ProfileRow = { id: string; slug: string; name: string; icon: string; subject: string; phone: string | null; whatsapp: string | null;
  facebook_url: string | null; instagram_url: string | null; tiktok_url: string | null; location_url: string | null;
  banner_artwork: string; banner_color: string | null; updated_at: string };

export function toAcademyProfile(row: ProfileRow, role: AcademyRole): AcademyProfile {
  // The database constraint already limits icons to this list.
  const icon = row.icon as (typeof ACADEMY_ICON_IDS)[number];
  return { id: row.id, slug: row.slug, name: row.name, icon, subject: row.subject, phone: row.phone, whatsapp: row.whatsapp,
    facebookUrl: row.facebook_url, instagramUrl: row.instagram_url, tiktokUrl: row.tiktok_url, locationUrl: row.location_url,
    // A retired artwork id reads as the fallback; the next save stores it.
    bannerArtwork: knownArtworkId(row.banner_artwork) ?? FALLBACK_ARTWORK, bannerColor: row.banner_color,
    updatedAt: row.updated_at, canEdit: isAcademyProfileEditor(role), canDelete: role === "owner" };
}

/** Session-bound read for the caller's active membership; null when the academy is unknown or inaccessible. Throws on load failure. */
export async function getAcademyProfile(slug: string): Promise<AcademyProfile | null> {
  const academy = await resolveStaffAcademy(slug);
  if (!academy) return null;
  const db = await createClient();
  const { data, error } = await db.from("academies").select(PROFILE_COLUMNS).eq("id", academy.id).maybeSingle();
  if (error) throw error;
  return data && toAcademyProfile(data, academy.role);
}
