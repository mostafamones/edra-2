import "@tanstack/react-start/server-only";

import { RECOVERY_WINDOW_SECONDS, type RecoveryTokens } from "./recovery";

/**
 * Native password recovery keeps the verified phone-code session on the server's side, like the web
 * flow's httpOnly cookie: the app receives only an opaque, encrypted, ten-minute ticket. It is not a JWT
 * (so the bearer API never accepts it), cannot be read or refreshed by the app, and is useful only for
 * setting a new password. Completion signs every session out, which revokes the sealed session and
 * makes any replay fail. The key is derived from the server-only service role key; rotating that key
 * invalidates outstanding tickets.
 */

const PREFIX = "rcv1.";
const INFO = new TextEncoder().encode("edra-native-recovery-ticket-v1");

async function ticketKey(secret: string) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: INFO },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

function serverSecret(env: Record<string, string | undefined>) {
  const secret = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return secret ? secret : null;
}

export type SealedTicket = { ticket: string; expiresAt: string };

/** Null when the server has no secret configured. */
export async function sealRecoveryTicket(
  tokens: RecoveryTokens, now = Date.now(), env: Record<string, string | undefined> = process.env,
): Promise<SealedTicket | null> {
  const secret = serverSecret(env);
  if (!secret) return null;
  const expires = now + RECOVERY_WINDOW_SECONDS * 1000;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify({ a: tokens.accessToken, r: tokens.refreshToken, e: expires }));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await ticketKey(secret), plain));
  const bytes = new Uint8Array(iv.length + sealed.length);
  bytes.set(iv);
  bytes.set(sealed, iv.length);
  return { ticket: PREFIX + Buffer.from(bytes).toString("base64url"), expiresAt: new Date(expires).toISOString() };
}

/** The sealed recovery session, or null when the ticket is malformed, tampered with or expired. */
export async function openRecoveryTicket(
  ticket: unknown, now = Date.now(), env: Record<string, string | undefined> = process.env,
): Promise<RecoveryTokens | null> {
  const secret = serverSecret(env);
  if (!secret || typeof ticket !== "string" || !ticket.startsWith(PREFIX) || ticket.length > 8192) return null;
  const body = ticket.slice(PREFIX.length);
  if (!/^[A-Za-z0-9_-]+$/.test(body)) return null;
  try {
    const bytes = Buffer.from(body, "base64url");
    if (bytes.length < 29) return null;
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, await ticketKey(secret), bytes.subarray(12));
    const value = JSON.parse(new TextDecoder().decode(plain)) as { a?: unknown; r?: unknown; e?: unknown };
    if (typeof value.a !== "string" || typeof value.r !== "string" || typeof value.e !== "number" || value.e <= now) return null;
    return { accessToken: value.a, refreshToken: value.r };
  } catch {
    return null;
  }
}
