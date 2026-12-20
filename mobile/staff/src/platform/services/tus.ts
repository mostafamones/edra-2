// Pure TUS 1.0 helpers for lesson video uploads to Bunny Stream (see media.ts `uploadVideo`).

/** TUS `Upload-Metadata`: comma-separated `key base64(value)` pairs (values here are ASCII: a MIME type and a UUID). */
export function tusMetadata(values: Record<string, string>): string {
  return Object.entries(values).map(([key, value]) => `${key} ${btoa(value)}`).join(',')
}

/** The created upload's URL from the TUS `Location` header: absolute, or a path on the creation endpoint's origin. */
export function tusLocation(endpoint: string, location: string | null): string | null {
  if (!location) return null
  if (/^https:\/\//i.test(location)) return location
  const origin = /^https:\/\/[^/?#]+/i.exec(endpoint)?.[0]
  return origin && location.startsWith('/') ? `${origin}${location}` : null
}
