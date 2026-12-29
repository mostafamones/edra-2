import { z } from "zod";

import { artworkColorSchema, artworkIdSchema } from "@/lib/artwork/schema";
import { normalizeEgyptianPhone } from "@/lib/phone";

import { ACADEMY_ICON_IDS } from "../validation";

/** Optional Egyptian mobile number: blank clears it, anything else must normalize. Not verified. */
const contactSchema = z.string().trim().nullable().transform((value, context) => {
  if (!value) return null;
  const normalized = normalizeEgyptianPhone(value);
  if (!normalized) {
    context.addIssue({ code: "custom", message: "Enter a valid Egyptian mobile number" });
    return z.NEVER;
  }
  return normalized;
});

/** The profile links; each must point at its own site. Hosts match the database checks on `public.academies`. */
export const PROFILE_LINKS = {
  facebookUrl: { label: "Facebook", hosts: /^((www|m)\.)?(facebook|fb)\.com$/, example: "https://facebook.com/…" },
  instagramUrl: { label: "Instagram", hosts: /^(www\.)?instagram\.com$/, example: "https://instagram.com/…" },
  tiktokUrl: { label: "TikTok", hosts: /^((www|vm|vt)\.)?tiktok\.com$/, example: "https://tiktok.com/@…" },
  locationUrl: { label: "Location", hosts: /^((www\.)?google\.[a-z.]+|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl)$/, example: "https://maps.app.goo.gl/…" },
} as const;
export type ProfileLink = keyof typeof PROFILE_LINKS;
export const PROFILE_LINK_KEYS = Object.keys(PROFILE_LINKS) as ProfileLink[];

/**
 * An optional link: blank clears it. A missing scheme or http becomes https, and the result must be on the link's own
 * site with a path, so `instagram.com/magd` and `https://www.instagram.com/magd/` both store as an https URL.
 */
function linkSchema(link: ProfileLink) {
  const { label, hosts } = PROFILE_LINKS[link];
  return z.string().trim().nullable().transform((value, context) => {
    if (!value) return null;
    const url = toUrl(value);
    const path = url ? url.pathname.replace(/\/+$/, "") : "";
    // google.com and goo.gl host more than maps, so a location there must be under /maps.
    const mapsOnly = link === "locationUrl" && url && (/^(www\.)?google\./.test(url.hostname) || url.hostname === "goo.gl");
    if (!url || !hosts.test(url.hostname) || !path || (mapsOnly && !/^\/maps(\/|$)/.test(url.pathname)) || /\s/.test(value)) {
      context.addIssue({ code: "custom", message: `Enter a ${label} link` });
      return z.NEVER;
    }
    const normalized = `https://${url.hostname}${path}${url.search}`;
    if (normalized.length > 300) {
      context.addIssue({ code: "custom", message: "Use a shorter link" });
      return z.NEVER;
    }
    return normalized;
  });
}

function toUrl(value: string) {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return url.username || url.password || url.port ? null : url;
  } catch {
    return null;
  }
}

/** The editable fields; unknown keys (slug, id, timestamps) are rejected, not ignored. Limits match the database. */
export const academyProfileSchema = z.strictObject({
  name: z.string().trim().min(2, "Enter at least 2 characters").max(100, "Use 100 characters or fewer"),
  icon: z.enum(ACADEMY_ICON_IDS, "Choose an icon"),
  subject: z.string().trim().min(1, "Enter a subject").max(60, "Use 60 characters or fewer"),
  phone: contactSchema,
  whatsapp: contactSchema,
  facebookUrl: linkSchema("facebookUrl"),
  instagramUrl: linkSchema("instagramUrl"),
  tiktokUrl: linkSchema("tiktokUrl"),
  locationUrl: linkSchema("locationUrl"),
  /** Banner artwork from the bundled library; a null color keeps the artwork's own. */
  bannerArtwork: artworkIdSchema,
  bannerColor: artworkColorSchema,
});

export type AcademyProfileFields = z.input<typeof academyProfileSchema>;
export type AcademyProfileInput = z.output<typeof academyProfileSchema>;

export type AcademyProfile = AcademyProfileInput & {
  id: string;
  slug: string;
  /** Compare-and-update baseline for the next save. */
  updatedAt: string;
  canEdit: boolean;
  /** Only the Owner may permanently delete the academy. */
  canDelete: boolean;
};

export function sameProfileValues(a: AcademyProfileInput, b: AcademyProfileInput) {
  return a.name === b.name && a.icon === b.icon && a.subject === b.subject && a.phone === b.phone && a.whatsapp === b.whatsapp
    && PROFILE_LINK_KEYS.every(key => a[key] === b[key])
    && a.bannerArtwork === b.bannerArtwork && a.bannerColor === b.bannerColor;
}
