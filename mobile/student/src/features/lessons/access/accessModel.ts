import type { AcademyAccess } from "../../../api/academies.ts";
import type { AccessStatus, LessonState, LockReason } from "../../../api/studentLessons.ts";
import { ACADEMY_TIME_ZONE } from "../library.ts";

/**
 * The lesson facts the access actions need, mapped from the lesson detail
 * (`GET …/academies/{academyId}/lessons/{lessonId}`, web/docs/api/student-lessons.md#lesson-detail) by the
 * page that owns it. Nothing here grants anything: the server rechecks every fact when an action is sent,
 * and the page rereads the lesson after every outcome.
 */
export type LessonAccessInput = Readonly<{
  /** The owning academy, never All academies. */
  academyId: string;
  academyName: string;
  /** The selected academy's learning state from the shared academy context. Only `active` offers actions. */
  academyAccess: AcademyAccess;
  /** "2026–27" (`yearSpan`) when known, for the extension confirmation. */
  yearLabel?: string | null;
  lessonId: string;
  title: string;
  state: LessonState;
  lockReason: LockReason | null;
  access: Readonly<{ status: AccessStatus; expiresAt: string | null }>;
  /** Name of the coupon type this lesson accepts, or `null` when it accepts none. */
  couponType: string | null;
  /** The academy's annual self-service extension is unused this year. */
  extensionAvailable: boolean;
  prerequisitesMet: boolean;
  prerequisites: readonly LessonPrerequisite[];
}>;

export type LessonPrerequisite = Readonly<{
  /** `access`: the required lesson was activated before. `assignment`/`exam`: officially submitted. */
  kind: "access" | "assignment" | "exam";
  lessonId: string;
  lessonTitle: string;
  assessmentId: string | null;
  title: string;
  satisfied: boolean;
}>;

/**
 * What the lesson page offers for access, derived only from the server's answer:
 *
 * - `none`: access is active (including a required-order lock) or the lesson is upcoming. Nothing to show.
 * - `academy`: the academy can't learn now; the page shows the academy state and no action.
 * - `coupon`: locked for access and accepts a coupon type; prerequisites are met.
 * - `prerequisites`: locked or expired, and the current requirements are unmet. `missing` lists them. The
 *   coupon or extension stays unavailable until they are met; no action bypasses them.
 * - `locked`: never granted and no coupon type; access comes from attendance or the academy.
 * - `extension`: expired, the annual extension is unused and requirements are met.
 * - `extension_used`: expired and this academy's extension for the year is spent.
 * - `revoked`: the latest grant was revoked; older grants never apply again and only a new grant can restore access.
 */
export type AccessOffer =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "academy"; access: Exclude<AcademyAccess, "active"> }>
  | Readonly<{ kind: "coupon"; couponType: string }>
  | Readonly<{ kind: "prerequisites"; missing: readonly LessonPrerequisite[]; expiredAt: string | null }>
  | Readonly<{ kind: "locked" }>
  | Readonly<{ kind: "extension"; expiredAt: string | null }>
  | Readonly<{ kind: "extension_used"; expiredAt: string | null }>
  | Readonly<{ kind: "revoked" }>;

/** A coupon is independent of the annual extension. Only the server knows prior redemption history. */
export function canRedeem(input: LessonAccessInput): boolean {
  return input.academyAccess === "active" && !!input.couponType && input.prerequisitesMet &&
    ((input.state === "locked" && input.lockReason === "access") || input.state === "expired" || input.state === "revoked");
}

export function accessOffer(input: LessonAccessInput): AccessOffer {
  if (input.academyAccess !== "active") return { kind: "academy", access: input.academyAccess };
  const missing = input.prerequisites.filter((item) => !item.satisfied);
  switch (input.state) {
    case "revoked":
      return { kind: "revoked" };
    case "expired": {
      const expiredAt = input.access.expiresAt;
      // Keep the spent allowance visible even when the student can still redeem a coupon.
      if (!input.extensionAvailable) return { kind: "extension_used", expiredAt };
      if (!input.prerequisitesMet) return { kind: "prerequisites", missing, expiredAt };
      return { kind: "extension", expiredAt };
    }
    case "locked":
      if (input.lockReason !== "access") return { kind: "none" };
      if (!input.prerequisitesMet) return { kind: "prerequisites", missing, expiredAt: null };
      return input.couponType ? { kind: "coupon", couponType: input.couponType } : { kind: "locked" };
    default:
      return { kind: "none" };
  }
}

/** The self-service extension's length; the period starts at activation. */
export const EXTENSION_MS = 48 * 60 * 60 * 1000;

/** The end time to show before confirmation. The receipt's `expires_at` is authoritative afterwards. */
export function extensionEndsAt(now: number): string {
  return new Date(now + EXTENSION_MS).toISOString();
}

/** Longest code the API accepts. */
export const COUPON_MAX_LENGTH = 100;

/**
 * The code to send, or why it can't be sent. The server accepts lowercase, spaces, hyphens and the batch
 * prefix (`REG-AB7K-9M3R`, `ab7k 9m3r`), so the client trims and uppercases and checks only that letters,
 * digits, spaces and hyphens remain and that at least the eight code characters are there. The server
 * decides everything else (`COUPON_UNAVAILABLE` with `format`) without consuming a coupon.
 */
export function couponCode(raw: string): Readonly<{ ok: true; code: string }> | Readonly<{ ok: false; error: "empty" | "format" }> {
  const code = raw.trim().toUpperCase();
  if (!code) return { ok: false, error: "empty" };
  if (code.length > COUPON_MAX_LENGTH || !/^[A-Z0-9 -]+$/.test(code)) return { ok: false, error: "format" };
  const compact = code.replace(/[\s-]/g, "");
  if (compact.length < 8 || compact.length > 12) return { ok: false, error: "format" };
  return { ok: true, code };
}

/** Two entries name the same code when they differ only by case, spaces or hyphens. */
export function sameCoupon(a: string, b: string): boolean {
  const compact = (value: string) => value.toUpperCase().replace(/[\s-]/g, "");
  return compact(a) === compact(b);
}

/**
 * "14 December · 8:00 PM" (`long`) or "17 Dec · 10:00 AM" (`short`) in the academy's time zone, whatever
 * the device's zone, as on the rest of the lesson pages.
 */
export function accessTime(iso: string, month: "long" | "short" = "long", locale?: string, hour12?: boolean): string {
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat(locale, { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month }).format(date);
  const time = new Intl.DateTimeFormat(locale, {
    timeZone: ACADEMY_TIME_ZONE,
    hour: hour12 === false ? "2-digit" : "numeric",
    minute: "2-digit",
    ...(hour12 === undefined ? {} : hour12 ? { hour12: true } : { hourCycle: "h23" }),
  }).format(date);
  return `${day} · ${time}`;
}
