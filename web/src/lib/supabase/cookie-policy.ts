import { publicEnv } from "@/lib/env/public";
import type { CookieOptionsWithName } from "@supabase/ssr";
import { platformOrigins } from "../routing";

/** New namespace avoids ambiguous old host-only cookies during the host migration. */
export const AUTH_COOKIE_NAME = "edra-auth-v1";

export function authCookieOptions(): CookieOptionsWithName {
  const configured = publicEnv.cookieDomain;
  const domain = configured?.replace(/^\./, "") || (process.env.NODE_ENV !== "production" ? "localhost" : undefined);
  if (!domain || (!(domain === "localhost" && process.env.NODE_ENV !== "production") && !/^[a-z0-9]+(?:[.-][a-z0-9]+)+$/.test(domain)) || domain.endsWith(".vercel.app") || domain === "vercel.app") {
    throw new Error("Configure an owned parent domain for shared authentication cookies.");
  }
  const origins = platformOrigins();
  for (const platform of ["staff", "student"] as const) {
    const hostname = new URL(origins[platform]).hostname;
    if (hostname !== domain && !hostname.endsWith(`.${domain}`)) {
      throw new Error("Authentication cookie domain must contain both configured platform hosts.");
    }
  }
  // Browsers reject Domain=localhost from app.localhost/learn.localhost.
  // Keep local sessions host-only; production retains the shared owned domain.
  return { name: AUTH_COOKIE_NAME, domain: domain === "localhost" ? undefined : domain, path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production" };
}

export function isLegacyAuthCookie(name: string) {
  const reference = new URL(publicEnv.supabaseUrl!).hostname.split(".")[0];
  return name === `sb-${reference}-auth-token` || name.startsWith(`sb-${reference}-auth-token.`) || name === `sb-${reference}-auth-token-code-verifier`;
}
