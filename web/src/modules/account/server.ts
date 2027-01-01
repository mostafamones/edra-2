import "@tanstack/react-start/server-only";

import { createHash } from "node:crypto";

import type { Authority } from "@/lib/supabase/authority";
import { GLOBAL_LEVELS } from "@/modules/academies";

import { parseTimeFormat, type TimeFormat } from "./time-format";
import { accountName } from "./validation";

/** Opaque version tag for an avatar path so bearer APIs never leak internal storage paths. */
export function avatarVersion(path: string | null): string | null {
  return path ? createHash("sha256").update(path).digest("hex").slice(0, 32) : null;
}

/** Same lifetime as the web avatar URL; clients re-read the profile to refresh it. */
export const AVATAR_URL_SECONDS = 60 * 60;

export const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

export const REMINDER_MINUTES = [0, 15, 30, 60] as const;
export type ReminderMinutes = (typeof REMINDER_MINUTES)[number];

export type StudentPreferences = {
  timeFormat: TimeFormat;
  autoAdvance: boolean;
  playbackSpeed: PlaybackSpeed;
  pushClasses: boolean;
  pushAssignments: boolean;
  pushExams: boolean;
  pushAnnouncements: boolean;
  classReminderMinutes: ReminderMinutes;
  saveRecentSearches: boolean;
};

export type StudentAccountSnapshot = {
  userId: string;
  fullName: string | null;
  displayName: string | null;
  name: string | null;
  avatarUrl: string | null;
  avatarExpiresAt: string | null;
  avatarVersion: string | null;
  loginPhone: string | null;
  parentPhone: string | null;
  parentVerified: boolean;
  levelId: string | null;
  levelLabel: string | null;
  preferences: StudentPreferences;
};

export type OwnProfile = { userId: string; name: string | null; avatarUrl: string | null; avatarExpiresAt: string | null };

const AVATAR_CACHE_LIMIT = 1024;
const AVATAR_REUSE_MARGIN_MS = 15 * 60 * 1000;
const avatarUrlCache = new Map<string, { avatarUrl: string; expiresAtMs: number }>();

async function signAvatar(authority: Authority, path: string | null, now: number) {
  if (!path) return { avatarUrl: null, avatarExpiresAt: null };
  // Cache key includes userId so callers only reuse signed URLs minted under their own Storage RLS policy.
  const cacheKey = `${authority.userId}:${path}`;
  const cached = avatarUrlCache.get(cacheKey);
  if (cached && now + AVATAR_REUSE_MARGIN_MS < cached.expiresAtMs) {
    return { avatarUrl: cached.avatarUrl, avatarExpiresAt: new Date(cached.expiresAtMs).toISOString() };
  }
  const signed = await authority.db.storage.from("avatars").createSignedUrl(path, AVATAR_URL_SECONDS).catch(() => null);
  if (!signed?.data?.signedUrl || signed.error) return { avatarUrl: null, avatarExpiresAt: null };
  const expiresAtMs = now + AVATAR_URL_SECONDS * 1000;
  if (avatarUrlCache.size >= AVATAR_CACHE_LIMIT) avatarUrlCache.delete(avatarUrlCache.keys().next().value!);
  avatarUrlCache.set(cacheKey, { avatarUrl: signed.data.signedUrl, expiresAtMs });
  return { avatarUrl: signed.data.signedUrl, avatarExpiresAt: new Date(expiresAtMs).toISOString() };
}

export async function signAvatarFor(authority: Authority, path: string | null, now = Date.now()) {
  const signed = await signAvatar(authority, path, now);
  return { ...signed, avatarVersion: avatarVersion(path) };
}

/**
 * The verified caller's own display profile, read as that caller (RLS and the owner-only avatar
 * policy stay active). The identity comes only from the authority, never from request input. A
 * failed avatar signing keeps the name and reports no picture; the storage path is never returned.
 */
export async function readOwnProfile(authority: Authority, now = Date.now()): Promise<OwnProfile> {
  const { db, userId } = authority;
  const { data, error } = await db.from("profiles").select("full_name, display_name, avatar_path").eq("id", userId).maybeSingle();
  if (error) throw error;
  const signed = await signAvatar(authority, data?.avatar_path ?? null, now);
  return { userId, name: accountName(data), ...signed };
}

function parseSpeed(value: unknown): PlaybackSpeed {
  const num = typeof value === "string" ? Number(value) : value;
  return typeof num === "number" && (PLAYBACK_SPEEDS as readonly number[]).includes(num) ? (num as PlaybackSpeed) : 1;
}

function parseReminder(value: unknown): ReminderMinutes {
  return typeof value === "number" && (REMINDER_MINUTES as readonly number[]).includes(value) ? (value as ReminderMinutes) : 30;
}

function mapPreferences(
  timeFormat: unknown,
  row: {
    auto_advance: boolean;
    playback_speed: number;
    push_classes: boolean;
    push_assignments: boolean;
    push_exams: boolean;
    push_announcements: boolean;
    class_reminder_minutes: number;
    save_recent_searches: boolean;
  } | null,
): StudentPreferences {
  return {
    timeFormat: parseTimeFormat(timeFormat),
    autoAdvance: row?.auto_advance ?? true,
    playbackSpeed: parseSpeed(row?.playback_speed),
    pushClasses: row?.push_classes ?? true,
    pushAssignments: row?.push_assignments ?? true,
    pushExams: row?.push_exams ?? true,
    pushAnnouncements: row?.push_announcements ?? true,
    classReminderMinutes: parseReminder(row?.class_reminder_minutes),
    saveRecentSearches: row?.save_recent_searches ?? true,
  };
}

/** Reads the verified student caller's global account profile, level and preferences. */
export async function readStudentAccount(authority: Authority, now = Date.now()): Promise<StudentAccountSnapshot> {
  const { db, userId } = authority;
  const [profileRes, studentRes, prefsRes] = await Promise.all([
    db.from("profiles").select("full_name, display_name, avatar_path, phone, time_format").eq("id", userId).maybeSingle(),
    db.from("student_profiles").select("level_id, parent_phone, parent_phone_verified_at").eq("user_id", userId).maybeSingle(),
    db.from("student_preferences")
      .select("auto_advance, playback_speed, push_classes, push_assignments, push_exams, push_announcements, class_reminder_minutes, save_recent_searches")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);
  if (profileRes.error) throw profileRes.error;
  if (studentRes.error) throw studentRes.error;
  if (prefsRes.error) throw prefsRes.error;

  const profile = profileRes.data;
  const student = studentRes.data;
  const signed = await signAvatar(authority, profile?.avatar_path ?? null, now);
  const levelId = student?.level_id ?? null;
  const levelLabel = levelId ? (GLOBAL_LEVELS.find((item) => item.id === levelId)?.label ?? null) : null;
  const parentVerified = Boolean(student?.parent_phone_verified_at);

  return {
    userId,
    fullName: profile?.full_name ?? null,
    displayName: profile?.display_name ?? null,
    name: accountName(profile),
    ...signed,
    avatarVersion: avatarVersion(profile?.avatar_path ?? null),
    loginPhone: profile?.phone ?? null,
    parentPhone: parentVerified ? (student?.parent_phone ?? null) : null,
    parentVerified,
    levelId,
    levelLabel,
    preferences: mapPreferences(profile?.time_format, prefsRes.data),
  };
}

export type StudentPreferencesPatch = Partial<StudentPreferences>;

/** Updates any subset of the caller's time format and student preferences atomically per table. */
export async function saveStudentPreferencesFor(authority: Authority, patch: StudentPreferencesPatch): Promise<StudentPreferences> {
  const { db, userId } = authority;
  let timeFormat: TimeFormat;
  if (patch.timeFormat !== undefined) {
    const { data, error } = await db.from("profiles").update({ time_format: patch.timeFormat }).eq("id", userId).select("time_format").maybeSingle();
    if (error || !data) throw error ?? new Error("profile_unavailable");
    timeFormat = parseTimeFormat(data.time_format);
  } else {
    const { data, error } = await db.from("profiles").select("time_format").eq("id", userId).maybeSingle();
    if (error) throw error;
    timeFormat = parseTimeFormat(data?.time_format);
  }

  const rowPatch: Record<string, unknown> = {};
  if (patch.autoAdvance !== undefined) rowPatch.auto_advance = patch.autoAdvance;
  if (patch.playbackSpeed !== undefined) rowPatch.playback_speed = patch.playbackSpeed;
  if (patch.pushClasses !== undefined) rowPatch.push_classes = patch.pushClasses;
  if (patch.pushAssignments !== undefined) rowPatch.push_assignments = patch.pushAssignments;
  if (patch.pushExams !== undefined) rowPatch.push_exams = patch.pushExams;
  if (patch.pushAnnouncements !== undefined) rowPatch.push_announcements = patch.pushAnnouncements;
  if (patch.classReminderMinutes !== undefined) rowPatch.class_reminder_minutes = patch.classReminderMinutes;
  if (patch.saveRecentSearches !== undefined) rowPatch.save_recent_searches = patch.saveRecentSearches;

  if (Object.keys(rowPatch).length > 0) {
    const { data, error } = await db.from("student_preferences")
      .upsert({ user_id: userId, ...rowPatch, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
      .select("auto_advance, playback_speed, push_classes, push_assignments, push_exams, push_announcements, class_reminder_minutes, save_recent_searches")
      .single();
    if (error || !data) throw error ?? new Error("preferences_unavailable");
    return mapPreferences(timeFormat, data);
  }

  const { data, error } = await db.from("student_preferences")
    .select("auto_advance, playback_speed, push_classes, push_assignments, push_exams, push_announcements, class_reminder_minutes, save_recent_searches")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return mapPreferences(timeFormat, data);
}

/** Staff app preferences: the shared time format plus concern push choices (a missing row means on). */
export type AccountPreferences = {
  timeFormat: TimeFormat;
  pushMessages: boolean;
  pushMentions: boolean;
  pushAdded: boolean;
};

export type AccountSnapshot = {
  userId: string;
  fullName: string | null;
  displayName: string | null;
  name: string | null;
  avatarUrl: string | null;
  avatarExpiresAt: string | null;
  avatarVersion: string | null;
  loginPhone: string | null;
  preferences: AccountPreferences;
};

const STAFF_PREFERENCE_COLUMNS = "push_messages, push_mentions, push_added";

function mapAccountPreferences(
  timeFormat: unknown,
  row: { push_messages: boolean; push_mentions: boolean; push_added: boolean } | null,
): AccountPreferences {
  return {
    timeFormat: parseTimeFormat(timeFormat),
    pushMessages: row?.push_messages ?? true,
    pushMentions: row?.push_mentions ?? true,
    pushAdded: row?.push_added ?? true,
  };
}

/** Reads the verified caller's global account profile and staff app preferences (no academy needed). */
export async function readAccount(authority: Authority, now = Date.now()): Promise<AccountSnapshot> {
  const { db, userId } = authority;
  const [profileRes, prefsRes] = await Promise.all([
    db.from("profiles").select("full_name, display_name, avatar_path, phone, time_format").eq("id", userId).maybeSingle(),
    db.from("staff_preferences").select(STAFF_PREFERENCE_COLUMNS).eq("user_id", userId).maybeSingle(),
  ]);
  if (profileRes.error) throw profileRes.error;
  if (prefsRes.error) throw prefsRes.error;

  const profile = profileRes.data;
  const signed = await signAvatar(authority, profile?.avatar_path ?? null, now);
  return {
    userId,
    fullName: profile?.full_name ?? null,
    displayName: profile?.display_name ?? null,
    name: accountName(profile),
    ...signed,
    avatarVersion: avatarVersion(profile?.avatar_path ?? null),
    loginPhone: profile?.phone ?? null,
    preferences: mapAccountPreferences(profile?.time_format, prefsRes.data),
  };
}

export type AccountPreferencesPatch = Partial<AccountPreferences>;

/** Updates any subset of the caller's time format and staff push preferences, per table. */
export async function saveAccountPreferencesFor(authority: Authority, patch: AccountPreferencesPatch): Promise<AccountPreferences> {
  const { db, userId } = authority;
  let timeFormat: TimeFormat;
  if (patch.timeFormat !== undefined) {
    const { data, error } = await db.from("profiles").update({ time_format: patch.timeFormat }).eq("id", userId).select("time_format").maybeSingle();
    if (error || !data) throw error ?? new Error("profile_unavailable");
    timeFormat = parseTimeFormat(data.time_format);
  } else {
    const { data, error } = await db.from("profiles").select("time_format").eq("id", userId).maybeSingle();
    if (error) throw error;
    timeFormat = parseTimeFormat(data?.time_format);
  }

  const rowPatch: { push_messages?: boolean; push_mentions?: boolean; push_added?: boolean } = {};
  if (patch.pushMessages !== undefined) rowPatch.push_messages = patch.pushMessages;
  if (patch.pushMentions !== undefined) rowPatch.push_mentions = patch.pushMentions;
  if (patch.pushAdded !== undefined) rowPatch.push_added = patch.pushAdded;

  if (Object.keys(rowPatch).length > 0) {
    const { data, error } = await db.from("staff_preferences")
      .upsert({ user_id: userId, ...rowPatch, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
      .select(STAFF_PREFERENCE_COLUMNS)
      .single();
    if (error || !data) throw error ?? new Error("preferences_unavailable");
    return mapAccountPreferences(timeFormat, data);
  }

  const { data, error } = await db.from("staff_preferences").select(STAFF_PREFERENCE_COLUMNS).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return mapAccountPreferences(timeFormat, data);
}
