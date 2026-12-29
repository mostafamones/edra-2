import { z } from "zod";

import { createClient } from "@/lib/supabase/client";

import { academyRoleSchema, type AcademyRole } from "./roles";

const membershipRowsSchema = z.array(
  z.object({
    academy_id: z.guid(),
    role: academyRoleSchema,
    academies: z.object({ name: z.string(), slug: z.string(), icon: z.string(), banner_artwork: z.string().nullish(), banner_color: z.string().nullish() }),
  }),
);

export type AcademyOpenYear = { id: string; academy_id: string; start_year: number; starts_on: string; ends_on: string };

export type AcademyEntry = {
  id: string;
  name: string;
  slug: string;
  icon: string;
  role: AcademyRole;
  /** The profile banner, whose gradient also colors the academy's tile; absent where a read does not include it. */
  bannerArtwork?: string | null;
  bannerColor?: string | null;
  /** Open academic year joined during SSR layout load; omitted on reads that do not select it. */
  activeYear?: AcademyOpenYear | null;
};

/** Active memberships only. RLS also hides a suspended membership from its own member. */
export async function listUserAcademies(userId: string): Promise<AcademyEntry[]> {
  const { data, error } = await createClient()
    .from("academy_memberships")
    .select("academy_id, role, academies!inner(name, slug, icon, banner_artwork, banner_color)")
    .eq("user_id", userId)
    .is("suspended_at", null);

  if (error) throw error;

  return membershipRowsSchema.parse(data ?? []).map((row) => ({
    id: row.academy_id,
    name: row.academies.name,
    slug: row.academies.slug,
    icon: row.academies.icon,
    role: row.role,
    bannerArtwork: row.academies.banner_artwork ?? null,
    bannerColor: row.academies.banner_color ?? null,
  }));
}
