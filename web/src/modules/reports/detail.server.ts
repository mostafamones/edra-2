import "@tanstack/react-start/server-only";

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

// Production redacts server-function errors. The real error travels to the browser only as
// AES-256-GCM ciphertext, so a report can carry it back without exposing provider details.

const VERSION = "e1";
const AAD = Buffer.from("edra-alert-report");
const MAX_DETAIL = 2000;

function key() {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required to seal error details.");
  return Buffer.from(hkdfSync("sha256", secret, "", "edra-error-detail", 32));
}

/** Message, Postgrest code/details/hint and the top stack lines of the error and its causes. */
export function describeError(error: unknown) {
  const lines: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current != null && depth < 4; depth++) {
    const value = current as { name?: unknown; message?: unknown; code?: unknown; details?: unknown; hint?: unknown; stack?: unknown; cause?: unknown };
    const head = typeof value === "object" ? `${String(value.name ?? "Error")}: ${String(value.message ?? "")}` : String(current);
    lines.push(depth === 0 ? head : `Caused by ${head}`);
    for (const field of ["code", "details", "hint"] as const) if (typeof value === "object" && value[field]) lines.push(`  ${field}: ${String(value[field])}`);
    if (typeof value === "object" && typeof value.stack === "string") lines.push(...value.stack.split("\n").slice(1, 6));
    current = typeof value === "object" ? value.cause : undefined;
  }
  return lines.join("\n").slice(0, MAX_DETAIL);
}

export function sealErrorDetail(detail: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(AAD);
  const body = Buffer.concat([cipher.update(detail.slice(0, MAX_DETAIL), "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64url"), body.toString("base64url"), cipher.getAuthTag().toString("base64url")].join(".");
}

export function openErrorDetail(sealed: string) {
  const [version, iv, body, tag] = sealed.split(".");
  if (version !== VERSION || !iv || !body || !tag) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    decipher.setAAD(AAD);
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8").slice(0, MAX_DETAIL);
  } catch {
    return null;
  }
}
