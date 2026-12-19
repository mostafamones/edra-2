import { isStudentInviteToken } from "./types";

/** Path of the student invite entry route; the token is the final segment. */
export const STUDENT_INVITE_PATH = "/invite/student/";

/**
 * Accepts a token directly or extracts it from an Edra student invite link. Only links on the given
 * origin are accepted; the URL is parsed, never fetched.
 */
export function parseStudentInviteLink(value: string, origin: string) {
  const text = value.trim();
  if (!text || text.length > 512) return null;
  if (isStudentInviteToken(text)) return text;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.origin !== new URL(origin).origin || url.username || url.password) return null;
  if (!url.pathname.startsWith(STUDENT_INVITE_PATH)) return null;
  const token = url.pathname.slice(STUDENT_INVITE_PATH.length).replace(/\/$/, "");
  return isStudentInviteToken(token) ? token : null;
}

/** Which authority an entry token carries: the academy's student invite or its public booking link. */
export type StudentEntryKind = "invite" | "booking";
export type StudentEntryReference = { kind: StudentEntryKind; token: string };

const ENTRY_PATHS: Array<[StudentEntryKind, RegExp]> = [
  ["invite", /^\/invite\/student\/([^/]+)\/?$/],
  ["booking", /^\/invite\/booking\/([^/]+)(?:\/join)?\/?$/],
];

/**
 * A scanned or pasted student invite or booking link on the student origin. The URL is parsed, never
 * fetched; any other origin, credentials in the URL, path or malformed token is rejected.
 */
export function parseStudentEntryLink(value: string, origin: string): StudentEntryReference | null {
  const text = value.trim();
  if (!text || text.length > 512) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.origin !== new URL(origin).origin || url.username || url.password) return null;
  for (const [kind, pattern] of ENTRY_PATHS) {
    const token = pattern.exec(url.pathname)?.[1];
    if (token !== undefined) return isStudentInviteToken(token) ? { kind, token } : null;
  }
  return null;
}
