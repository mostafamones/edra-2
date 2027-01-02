import "@tanstack/react-start/server-only";

import { redirect } from "@/lib/navigation";
import { tryRequestCache } from "@/lib/server/try-request-cache";
import { cookieAuthority, type Authority, type Db } from "../../lib/supabase/authority";
import { createClient } from "../../lib/supabase/server";
import { validAcademySlug } from "../../lib/routing";
import type { AcademyEntry } from "./queries";
import { isAcademyRole } from "./roles";

const readStaffAcademies = tryRequestCache(async (client: Db, userId: string, isCookieSession: boolean): Promise<AcademyEntry[]> => {
  const { data, error } = await client.from("academy_memberships")
    .select("academy_id, role, academies!inner(name, slug, icon, banner_artwork, banner_color, academic_years(id, start_year, starts_on, ends_on, closed_at))")
    .eq("user_id", userId).is("suspended_at", null).order("academy_id");
  // The database refuses ended sessions; the browser cookie must be cleared through sign-out.
  if (isCookieSession && error?.code === "EDRA_SESSION_INACTIVE") redirect("/auth/session-ended");
  if (error) throw error;
  return (data ?? []).flatMap(row => {
    if (!isAcademyRole(row.role)) return [];
    const { banner_artwork: bannerArtwork, banner_color: bannerColor, academic_years: years, ...academy } = row.academies;
    const open = Array.isArray(years) ? years.find((y) => y.closed_at === null && y.starts_on && y.ends_on) : undefined;
    const activeYear = Array.isArray(years)
      ? (open ? { id: open.id, academy_id: row.academy_id, start_year: open.start_year, starts_on: open.starts_on!, ends_on: open.ends_on! } : null)
      : undefined;
    return [{ id: row.academy_id, role: row.role, ...academy, bannerArtwork, bannerColor, ...(activeYear !== undefined ? { activeYear } : {}) }];
  });
});

/**
 * Session-bound read of the caller's active memberships; a suspended membership grants nothing. RLS remains active; no service-role client. Pass a verified
 * `authority` for token-authenticated API requests; it defaults to the cookie session.
 */
export async function listStaffAcademies(authority?: Authority | null): Promise<AcademyEntry[]> {
  const caller = authority === undefined ? await cookieAuthority() : authority;
  if (!caller) return [];
  return readStaffAcademies(caller.db, caller.userId, !authority);
}

/** Unknown and inaccessible slugs both return null, without an alternative academy. */
export async function resolveStaffAcademy(slug: string): Promise<AcademyEntry | null> {
  if (!validAcademySlug(slug)) return null;
  return (await listStaffAcademies()).find(academy => academy.slug === slug) ?? null;
}

/** The signed-in account's own suspended memberships; nothing about coworkers is disclosed. */
export async function listSuspendedStaffAcademies(): Promise<Omit<AcademyEntry, "role">[]> {
  const client = await createClient();
  const { data, error } = await client.rpc("own_suspended_staff_academies");
  return error ? [] : data ?? [];
}

/** Only the signed-in account's own previous removal is disclosed. */
export async function wasRemovedFromAcademy(slug: string) {
  if (!validAcademySlug(slug)) return false;
  const client = await createClient();
  const { data, error } = await client.rpc("was_removed_from_academy", { p_slug: slug });
  return !error && data === true;
}
