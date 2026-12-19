import "@tanstack/react-start/server-only";

import { cookieAuthority } from "../../lib/supabase/authority";

import {
  deleteAccountFor,
  removeAvatarFor,
  saveProfileFor,
  SIGNED_OUT,
  uploadAvatarFor,
  type AvatarResult,
  type ProfileResult,
} from "./operations.server";
import { DELETE_CONFIRMATION, profileSchema } from "./validation";

export type { AvatarResult, ProfileResult } from "./operations.server";

/** Cookie (web) entry points; the bearer API calls the `…For(authority, …)` operations directly. */

/** Saves the caller's full name and optional display name together. */
export async function saveProfile(input: unknown): Promise<ProfileResult> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    const fields = parsed.error.flatten().fieldErrors;
    return { ok: false, message: "Check the highlighted fields.", fieldErrors: { fullName: fields.fullName?.[0], displayName: fields.displayName?.[0] } };
  }
  const authority = await cookieAuthority();
  if (!authority) return { ok: false, message: SIGNED_OUT };
  return saveProfileFor(authority, parsed.data);
}

/**
 * Stores the browser's final square crop as a new immutable object and switches the profile to it
 * only if the avatar is still `expected`. A losing or failed switch removes its own upload.
 */
export async function uploadAvatar(form: FormData): Promise<AvatarResult> {
  const file = form.get("file");
  const expected = form.get("expected");
  if (!(file instanceof Blob) || (expected !== null && typeof expected !== "string")) {
    return { ok: false, message: "Choose an image to upload." };
  }
  const authority = await cookieAuthority();
  if (!authority) return { ok: false, message: SIGNED_OUT };
  const result = await uploadAvatarFor(authority, new Uint8Array(await file.arrayBuffer()), expected || null);
  return result.ok
    ? { ok: true, avatarPath: result.avatarPath }
    : { ok: false, message: result.message, ...(result.avatarPath !== undefined ? { avatarPath: result.avatarPath } : {}) };
}

/** Removes the caller's picture if it is still `expected`, restoring the initials fallback. */
export async function removeAvatar(expected: string | null): Promise<AvatarResult> {
  if (expected !== null && typeof expected !== "string") return { ok: false, message: "Couldn’t remove your picture." };
  const authority = await cookieAuthority();
  if (!authority) return { ok: false, message: SIGNED_OUT };
  const result = await removeAvatarFor(authority, expected);
  return result.ok
    ? { ok: true, avatarPath: null }
    : { ok: false, message: result.message, avatarPath: result.avatarPath };
}

/**
 * Erases the caller's picture, then anonymizes the account (`delete_my_account`): personal data and
 * sign-in identity are erased and every session ends; academy history keeps the "Deleted user" row.
 */
export async function deleteAccount(confirmation: unknown): Promise<{ ok: true } | { ok: false; message: string }> {
  if (typeof confirmation !== "string" || confirmation.trim().toLowerCase() !== DELETE_CONFIRMATION) {
    return { ok: false, message: `Type “${DELETE_CONFIRMATION}” to confirm.` };
  }
  const authority = await cookieAuthority();
  if (!authority) return { ok: false, message: SIGNED_OUT };
  const result = await deleteAccountFor(authority, confirmation, { signOutLocal: true });
  return result.ok ? { ok: true } : { ok: false, message: result.message };
}
