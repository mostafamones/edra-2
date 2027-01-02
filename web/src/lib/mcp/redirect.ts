/**
 * Callback rules for assistants that register themselves or publish a Client ID Metadata Document. Shared by the OAuth
 * server and the gateway, which allows the consent form to redirect only to the requested callback.
 */
const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
// Schemes that would run code, read local data or leave the browser in an unsafe state if used as an OAuth callback.
const deniedSchemes = new Set(["javascript:", "data:", "file:", "blob:", "about:", "vbscript:", "filesystem:", "ws:", "wss:", "ftp:", "mailto:", "tel:", "sms:", "intent:", "chrome:", "edge:", "view-source:"]);

/** A callback Edra may send an authorization code to: HTTPS, HTTP on loopback, or a native app's private scheme. */
export function callbackUrl(value: string | null | undefined): URL | null {
  if (!value || value.length > 512) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.hash || url.username || url.password || url.href !== value && url.href !== value + "/") return null;
  if (url.protocol === "https:") return url.hostname ? url : null;
  if (url.protocol === "http:") return loopbackHosts.has(url.hostname) ? url : null;
  return /^[a-z][a-z0-9+.-]*:$/.test(url.protocol) && !deniedSchemes.has(url.protocol) ? url : null;
}

/** Loopback callbacks may use any port at request time (RFC 8252 §7.3); every other callback matches exactly. */
export function callbackMatches(registered: string, requested: string) {
  if (registered === requested) return true;
  const a = callbackUrl(registered), b = callbackUrl(requested);
  if (!a || !b || a.protocol !== "http:" || b.protocol !== "http:" || !loopbackHosts.has(a.hostname)) return false;
  return a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search;
}

/** A CSP `form-action` source for the callback, or null when the value isn't an allowed callback. */
export function callbackSource(value: string | null | undefined) {
  const url = callbackUrl(value);
  if (!url) return null;
  const source = url.protocol === "https:" ? url.origin : url.protocol === "http:" ? `http://${url.hostname}:*` : url.protocol;
  // Defense in depth: the source is placed in a header, so it must not carry separators.
  return /^[a-z][a-z0-9+.-]*:(\/\/[a-z0-9.\-[\]:*]+)?$/i.test(source) ? source : null;
}

/** What the consent screen names as the place the assistant returns to. */
export function callbackLabel(value: string) {
  const url = callbackUrl(value);
  if (!url) return value;
  return url.protocol === "https:" ? url.host : url.protocol === "http:" ? "an app on this device" : `the ${url.protocol.slice(0, -1)} app`;
}
