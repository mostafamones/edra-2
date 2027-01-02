import "@tanstack/react-start/server-only";

import { z } from "zod";

import { tryRequestCache } from "@/lib/server/try-request-cache";
import { isAcademyRole, type AcademyRole } from "@/modules/academies/roles";
import { cookieAuthority, type Authority, type Db } from "./authority";

/** A verified caller with an active staff membership in one academy. */
export type AcademyMember = Authority & { role: AcademyRole };

const readMembership = tryRequestCache(async (academyId: string, userId: string, db: Db): Promise<AcademyMember | null> => {
  const { data, error } = await db.from("academy_memberships").select("role")
    .eq("academy_id", academyId).eq("user_id", userId).is("suspended_at", null).maybeSingle();
  if (error || !data || !isAcademyRole(data.role)) return null;
  return { db, userId, role: data.role };
});

/**
 * The caller's own active (unsuspended) staff membership in `academyId`, or null.
 *
 * Omitting `authority` resolves the request's cookie session (recovery sessions are refused); a
 * supplied bearer authority is used as is and never falls back to cookies, and an explicit `null`
 * denies. The query runs as the caller, so RLS applies, and results are memoized only within the
 * current request (never across requests).
 * This is membership only: each domain keeps its own role checks, and the database re-checks.
 */
export async function academyMember(academyId: string, authority?: Authority | null): Promise<AcademyMember | null> {
  if (!z.guid().safeParse(academyId).success) return null;
  const caller = authority === undefined ? await cookieAuthority() : authority;
  if (!caller) return null;
  return readMembership(academyId, caller.userId, caller.db);
}
