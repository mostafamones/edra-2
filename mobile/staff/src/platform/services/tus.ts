// Resumable TUS 1.0 transport for lesson videos sent to Bunny Stream (see media.ts `uploadVideo`). Pure: the network
// and the device's byte transfer come in through `TusIO`, so the protocol is tested without a network or a device.
//
// Chunks match the web client (tus-js-client, 50 MB chunks, the same retry delays). Each chunk is one PATCH from the
// server's acknowledged offset; after any failure the next attempt asks the server for its offset (HEAD) and continues
// from there. The created upload's location and acknowledged offset are reported to the caller (`onPoint`), which
// keeps them only in memory so a Retry in the same lesson continues the same provider upload. The presigned headers,
// the upload URL and file names are credentials or personal data and are never logged.
import type { TusPoint, VideoTransfer, VideoUpload } from '../../features/learning/models.ts'

/** Bytes per PATCH, as on the web (`chunkSize: 50 * 1024 * 1024`). */
export const TUS_CHUNK_BYTES = 50 * 1024 * 1024
/** Waits before each automatic retry, as on the web. A chunk that is acknowledged resets the count. */
export const TUS_RETRY_DELAYS: readonly number[] = [0, 3000, 5000, 10000, 20000, 60000]
/** Credentials closer than this to expiry are refreshed before the next request. */
export const TUS_REFRESH_MS = 10 * 60 * 1000
/** Creation and offset requests that take longer than this are abandoned and retried. */
export const TUS_REQUEST_MS = 30_000

/** The presigned headers Bunny Stream expects on every TUS request (`web/src/lib/video/bunny.ts`). */
const CREDENTIALS = ['AuthorizationSignature', 'AuthorizationExpire', 'VideoId', 'LibraryId'] as const

/** A response whose headers are read by name, case-insensitively. */
export type TusResponse = Readonly<{ status: number; header(name: string): string | null; url?: string | null }>

export type TusIO = Readonly<{
  /** A bodiless request (POST creation, HEAD offset) without cookies, without following redirects. */
  request(url: string, init: { method: 'POST' | 'HEAD'; headers: Record<string, string>; signal: AbortSignal }): Promise<TusResponse>
  /** PATCHes bytes `[start, start + length)` of the device file, streamed from disk. */
  sendChunk(url: string, file: Readonly<{ uri: string; bytes: number }>, start: number, length: number, headers: Record<string, string>, signal: AbortSignal): Promise<TusResponse>
  /**
   * The device file's actual size in bytes, read from disk. Picker metadata can differ from the cached copy that is
   * sent (Android reports the original asset's size), so `Upload-Length` and every chunk use this size instead.
   */
  size(uri: string): Promise<number>
  /** Resolves after `ms`; rejects when `signal` aborts. */
  wait(ms: number, signal: AbortSignal): Promise<void>
  now(): number
}>

/** A refusal no automatic retry can fix (malformed target, redirect, foreign location, rejected credentials, changed file). */
export class TusRefused extends Error {}
/** The picked file can't be sent as it was chosen (unreadable, empty, or shorter than its size): it must be picked again. */
export const tusFileRefused = (error: unknown) => error instanceof TusRefused && error.message === 'file'
/**
 * The picked file's size: the measured size of the file on disk when it can be read, otherwise the picker's reported
 * size. Picker metadata is never trusted over the file itself (Android reports the original asset's size for the
 * cached copy that is actually sent).
 */
export function pickedBytes(measured: number | null | undefined, reported: number | null | undefined): number {
  if (typeof measured === 'number' && Number.isSafeInteger(measured) && measured > 0) return measured
  return typeof reported === 'number' && Number.isSafeInteger(reported) && reported > 0 ? reported : 0
}

/** A provider answer that may succeed on another attempt. */
class TusRetry extends Error {
  readonly status: number
  constructor(status: number) {
    super(`tus ${status}`)
    this.status = status
  }
}

/** TUS `Upload-Metadata`: comma-separated `key base64(value)` pairs (values here are ASCII: a MIME type and a UUID). */
export function tusMetadata(values: Record<string, string>): string {
  return Object.entries(values).map(([key, value]) => `${key} ${btoa(value)}`).join(',')
}

const parse = (value: string): URL | null => {
  try { return new URL(value) } catch { return null }
}

/** An absolute `https://` URL without embedded user info, or null. */
function secureUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value)) return null
  const url = parse(value)
  return url && url.protocol === 'https:' && !url.username && !url.password && !!url.hostname ? url : null
}

const headerValue = (value: unknown) => typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value) ? value : null

/**
 * Validates a `POST .../uploads` TUS answer: an absolute HTTPS creation URL and non-empty presigned headers. Only the
 * four presigned headers are kept. Null when the answer can't be used safely (nothing is sent then).
 */
export function videoTarget(answer: { url?: unknown; headers?: unknown; expires_at?: unknown }, assetId: string): VideoUpload | null {
  const url = secureUrl(answer.url)
  const given = (answer.headers && typeof answer.headers === 'object' ? answer.headers : {}) as Record<string, unknown>
  const headers: Record<string, string> = {}
  for (const name of CREDENTIALS) {
    const value = headerValue(given[name])
    if (!value) return null
    headers[name] = value
  }
  if (!url) return null
  const expires = typeof answer.expires_at === 'string' ? Date.parse(answer.expires_at) : NaN
  return { url: url.href, headers, assetId, expiresAt: Number.isFinite(expires) ? expires : null }
}

/**
 * The created upload's URL from the TUS `Location` header: an absolute HTTPS URL or an absolute path, resolved
 * against the creation endpoint and restricted to its origin (Bunny's `https://video.bunnycdn.com`). Protocol-relative,
 * relative, non-HTTPS and foreign-origin locations are refused.
 */
export function tusLocation(endpoint: string, location: string | null): string | null {
  const base = secureUrl(endpoint)
  if (!base || !location || location.startsWith('//') || location.startsWith('\\')) return null
  if (!location.startsWith('/') && !/^https:\/\//i.test(location)) return null
  let resolved: URL
  try { resolved = new URL(location, base) } catch { return null }
  if (resolved.protocol !== 'https:' || resolved.origin !== base.origin || resolved.username || resolved.password) return null
  return resolved.href
}

/** Signed storage answers 409 when an earlier attempt already stored the document: that counts as stored. */
export function documentStored(status: number): boolean {
  return status === 409 || (status >= 200 && status < 300)
}

const offsetOf = (response: TusResponse): number | null => {
  const value = response.header('Upload-Offset')
  return value !== null && /^\d+$/.test(value.trim()) ? Number(value.trim()) : null
}

/** Transient: worth another attempt after asking the server for its offset. */
const transient = (status: number) => status === 0 || status === 409 || status === 423 || status === 429 || status >= 500

/**
 * Sends one video over resumable TUS. Resolves once the provider acknowledges every byte (or a credential refresh
 * says it already has them); rejects with `TusRefused` for refusals, with another error when retries ran out, and
 * with `cancelled` when `signal` aborts. Never resolves on a partial upload.
 */
export async function sendVideo(
  target: VideoUpload,
  picked: Readonly<{ uri: string; mimeType: string | null; bytes: number }>,
  signal: AbortSignal,
  transfer: VideoTransfer,
  io: TusIO,
): Promise<void> {
  const cancelled = () => new Error('cancelled')
  const checked = videoTarget({ url: target.url, headers: target.headers, expires_at: null }, target.assetId)
  if (!checked) throw new TusRefused('target')
  if (!Number.isSafeInteger(picked.bytes) || picked.bytes <= 0 || !picked.mimeType) throw new TusRefused('file')
  if (signal.aborted) throw cancelled()
  // `Upload-Length` and the bytes sent must agree: both come from the file on disk, not the size it was picked with.
  let measured: number
  try { measured = await io.size(picked.uri) } catch { throw new TusRefused('file') }
  if (signal.aborted) throw cancelled()
  if (!Number.isSafeInteger(measured) || measured <= 0) throw new TusRefused('file')
  const file = { uri: picked.uri, mimeType: picked.mimeType, bytes: measured }
  const endpoint = checked.url
  const videoId = checked.headers.VideoId
  const libraryId = checked.headers.LibraryId
  let credentials = { ...checked.headers }
  let expiresAt = target.expiresAt
  // A remembered upload is only continued on the same provider origin and for the same provider video. After the
  // server replaced the video (another VideoId or LibraryId), the old upload is forgotten before any request and a new
  // one is created.
  const resume = transfer.resume
  let point: TusPoint | null = resume && tusLocation(endpoint, resume.location) === resume.location
    && resume.videoId === videoId && resume.libraryId === libraryId ? resume : null
  if (resume && !point) transfer.onPoint(null)
  let verified = false
  let failures = 0
  // Credentials were renewed after a 401/403 and no chunk has been acknowledged since: another rejection is final.
  let authRefreshed = false
  // The provider rejected the current credentials: they are never sent again, only fresh ones.
  let rejected = false

  const remember = (next: Readonly<{ location: string; offset: number }> | null) => {
    point = next && { location: next.location, offset: next.offset, videoId, libraryId }
    transfer.onPoint(point)
  }
  const tus = () => ({ ...credentials, 'Tus-Resumable': '1.0.0' })
  /**
   * Fresh credentials for the same provider video (endpoint, VideoId and LibraryId); true when the provider already
   * has every byte. A definitive refusal is final; no answer right now is retried.
   */
  const refresh = async (): Promise<boolean> => {
    const fresh = await transfer.refresh()
    if (signal.aborted) throw cancelled()
    if (fresh === 'complete') return true
    if (fresh === 'refused') throw new TusRefused('refresh')
    if (!fresh) throw new TusRetry(0)
    const next = videoTarget({ url: fresh.url, headers: fresh.headers, expires_at: null }, target.assetId)
    if (!next || next.headers.VideoId !== videoId || next.headers.LibraryId !== libraryId || next.url !== endpoint) throw new TusRefused('target')
    credentials = { ...next.headers }
    expiresAt = fresh.expiresAt
    return false
  }
  /** One bodiless request under the overall signal and a per-request timeout; redirects are refusals. */
  const request = async (url: string, method: 'POST' | 'HEAD', headers: Record<string, string>) => {
    const timed = new AbortController()
    const abort = () => timed.abort()
    const timer = setTimeout(abort, TUS_REQUEST_MS)
    signal.addEventListener('abort', abort)
    try {
      const response = await io.request(url, { method, headers, signal: timed.signal })
      if (signal.aborted) throw cancelled()
      if ((response.status >= 300 && response.status < 400) || (response.url && parse(response.url)?.href !== parse(url)?.href)) throw new TusRefused('redirect')
      return response
    } catch (error) {
      if (signal.aborted) throw cancelled()
      if (error instanceof TusRefused) throw error
      throw timed.signal.aborted ? new TusRetry(0) : error
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
    }
  }
  const status = (response: TusResponse, expected: (status: number) => boolean) => {
    if (expected(response.status)) return
    if (response.status === 401 || response.status === 403) throw new TusRetry(response.status)
    if (transient(response.status)) throw new TusRetry(response.status)
    throw new TusRefused(`status ${response.status}`)
  }

  while (true) {
    if (signal.aborted) throw cancelled()
    try {
      if (rejected) {
        // A failed refresh throws here and is retried after the next delay; the acknowledged point is kept.
        if (await refresh()) return
        rejected = false
        authRefreshed = true
      } else if (expiresAt !== null && expiresAt - io.now() < TUS_REFRESH_MS) {
        try {
          if (await refresh()) return
        } catch (error) {
          // Unexpired credentials stay usable when a refresh isn't available right now.
          if (error instanceof TusRefused || signal.aborted || expiresAt <= io.now()) throw error
        }
      }
      if (!point) {
        const created = await request(endpoint, 'POST', {
          ...tus(), 'Upload-Length': String(file.bytes), 'Upload-Metadata': tusMetadata({ filetype: file.mimeType, title: target.assetId }),
        })
        status(created, (s) => s === 201)
        const location = tusLocation(endpoint, created.header('Location'))
        if (!location) throw new TusRefused('location')
        remember({ location, offset: 0 })
        verified = true
      } else if (!verified) {
        const head = await request(point.location, 'HEAD', tus())
        // The provider forgot the upload (expired or replaced): the next attempt starts a new one for the same video.
        if (head.status === 404 || head.status === 410) {
          remember(null)
          throw new TusRetry(head.status)
        }
        status(head, (s) => s === 200 || s === 204)
        const offset = offsetOf(head)
        const length = head.header('Upload-Length')
        if (offset === null) throw new TusRetry(head.status)
        if (offset > file.bytes || (length !== null && length.trim() !== String(file.bytes))) {
          remember(null)
          throw new TusRetry(head.status)
        }
        remember({ location: point.location, offset })
        verified = true
      }
      const current: TusPoint = point!
      if (current.offset === file.bytes) return
      const length = Math.min(TUS_CHUNK_BYTES, file.bytes - current.offset)
      const sent = await io.sendChunk(current.location, file, current.offset, length, {
        ...tus(), 'Upload-Offset': String(current.offset), 'Content-Type': 'application/offset+octet-stream',
      }, signal)
      if (signal.aborted) throw cancelled()
      if (sent.status === 404 || sent.status === 410) {
        remember(null)
        throw new TusRetry(sent.status)
      }
      status(sent, (s) => s === 204 || s === 200)
      // A short or missing acknowledgement is not success: the next attempt asks for the server's offset.
      if (offsetOf(sent) !== current.offset + length) throw new TusRetry(sent.status)
      remember({ location: current.location, offset: current.offset + length })
      failures = 0
      // Credentials that expire later in a long upload can be renewed again.
      authRefreshed = false
      if (current.offset + length === file.bytes) return
    } catch (error) {
      if (signal.aborted) throw cancelled()
      if (error instanceof TusRefused) {
        remember(null)
        throw error
      }
      verified = false
      if (error instanceof TusRetry && (error.status === 401 || error.status === 403)) {
        // Renewed credentials rejected again before any progress: final.
        if (authRefreshed) {
          remember(null)
          throw new TusRefused(`status ${error.status}`)
        }
        // The next attempt starts with a refresh, right away; a failed refresh waits like any other failure.
        rejected = true
        continue
      }
      if (failures >= TUS_RETRY_DELAYS.length) throw error
      await io.wait(TUS_RETRY_DELAYS[failures++]!, signal).catch(() => { throw cancelled() })
    }
  }
}
