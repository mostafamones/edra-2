import type { Fetch } from "./client.ts";

/**
 * Transport for Edra's public (`security: []`) endpoints: signup, password recovery and the signed-out
 * invitation preview (docs/api/student-onboarding.md#transport-and-credentials). These take no credentials:
 * the request carries no `Authorization` header and omits cookies, and the server answers any credential with
 * `400 UNEXPECTED_CREDENTIALS`. It shares nothing with the bearer `ApiClient` or the auth authority.
 *
 * Secrets (claims, passwords, codes, recovery tickets) travel only in JSON bodies. A response that was
 * redirected, or a 3xx, is never trusted: the body may have been replayed elsewhere, so the outcome is
 * unknown. Results never throw and never carry the request body.
 */

/** Why no usable response was read. */
export type PublicTransportKind =
  /** No response (offline, timeout, TLS) or a redirect; the request may have reached the server if `outcomeUnknown`. */
  | "network"
  /** A 2xx whose body failed validation. The server acted on the request. */
  | "unreadable"
  /** The caller's signal aborted. */
  | "cancelled";

export type PublicFailure =
  | Readonly<{
      kind: "rejected";
      status: number;
      /** Stable server code (`THROTTLED`, `INVALID_CODE`, …), or `UNCODED_ERROR` when the body had none. */
      code: string;
      /** Seconds from `Retry-After`, when present. */
      retryAfter: number | null;
      details: unknown;
    }>
  | Readonly<{ kind: PublicTransportKind; outcomeUnknown: boolean }>;

export type PublicResult<T> = Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; failure: PublicFailure }>;

export type PublicRequest<T> = Readonly<{
  /** Validates the parsed 2xx JSON and returns the typed value; throwing makes the response `unreadable`. */
  decode: (json: unknown) => T;
  signal?: AbortSignal;
  /**
   * `idempotent`: the documented contract makes repeating this exact request safe (status reads, signup
   * completion, preview), so lost responses and 502–504 are retried automatically with backoff. Anything
   * else is sent once; the caller decides.
   */
  retry?: "none" | "idempotent";
}>;

export type PublicApiOptions = Readonly<{
  /** The validated HTTPS API origin (`EXPO_PUBLIC_EDRA_API_ORIGIN`). */
  origin: string;
  fetch: Fetch;
  newId: () => string;
  timeoutMs?: number;
  /** Delays before each automatic retry of an idempotent request. */
  retryDelaysMs?: readonly number[];
  /** Injectable wait (tests). Must reject or resolve promptly when `signal` aborts. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}>;

const RETRY_STATUSES = new Set([502, 503, 504]);
const DEFAULT_RETRY_DELAYS = [500, 1500] as const;

export class PublicApiClient {
  private readonly options: PublicApiOptions;
  private readonly origin: string;

  constructor(options: PublicApiOptions) {
    this.options = options;
    this.origin = options.origin.replace(/\/+$/, "");
  }

  /** POSTs `body` as JSON to a relative path (`api/v1/...`). */
  async post<T>(path: string, body: Readonly<Record<string, unknown>>, request: PublicRequest<T>): Promise<PublicResult<T>> {
    if (!isRelativePath(path)) throw new Error("Invalid public API path.");
    const url = `${this.origin}/${path}`;
    const encoded = JSON.stringify(body);
    const delays = request.retry === "idempotent" ? (this.options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS) : [];
    const sleep = this.options.sleep ?? wait;
    let sent = false;
    for (let attempt = 0; ; attempt += 1) {
      const result = await this.send(url, encoded, request);
      if (!result.ok && result.failure.kind !== "rejected" && result.failure.outcomeUnknown) sent = true;
      const retryable =
        !result.ok &&
        ((result.failure.kind === "network") ||
          (result.failure.kind === "rejected" && RETRY_STATUSES.has(result.failure.status)));
      if (!retryable || attempt >= delays.length) {
        // An earlier attempt may have been applied even if the last one was refused before reaching it.
        if (!result.ok && result.failure.kind === "network" && sent) {
          return { ok: false, failure: { kind: "network", outcomeUnknown: true } };
        }
        return result;
      }
      if (request.signal?.aborted) return { ok: false, failure: { kind: "cancelled", outcomeUnknown: sent } };
      try {
        await sleep(delays[attempt]!, request.signal ?? new AbortController().signal);
      } catch {
        return { ok: false, failure: { kind: "cancelled", outcomeUnknown: sent } };
      }
      if (request.signal?.aborted) return { ok: false, failure: { kind: "cancelled", outcomeUnknown: sent } };
    }
  }

  private async send<T>(url: string, body: string, request: PublicRequest<T>): Promise<PublicResult<T>> {
    const { signal } = request;
    if (signal?.aborted) return { ok: false, failure: { kind: "cancelled", outcomeUnknown: false } };
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.options.timeoutMs ?? 15_000);

    let response: Response;
    let text: string;
    try {
      response = await this.options.fetch(url, {
        method: "POST",
        // No Authorization header, ever.
        headers: { Accept: "application/json", "Content-Type": "application/json", "X-Request-Id": this.options.newId() },
        body,
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
      });
      text = await response.text();
    } catch {
      const cancelled = signal?.aborted === true && !timedOut;
      // The body was handed to the network: it may have been applied.
      return { ok: false, failure: { kind: cancelled ? "cancelled" : "network", outcomeUnknown: true } };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
    if (signal?.aborted) return { ok: false, failure: { kind: "cancelled", outcomeUnknown: true } };

    // Platforms that follow redirects despite `redirect: "error"` report it here. Never trust the result.
    const finalUrl = typeof response.url === "string" && response.url ? response.url : url;
    if (response.redirected === true || finalUrl !== url || (response.status >= 300 && response.status < 400)) {
      return { ok: false, failure: { kind: "network", outcomeUnknown: true } };
    }

    const { status } = response;
    if (status >= 200 && status < 300) {
      try {
        return { ok: true, value: request.decode(JSON.parse(text)) };
      } catch {
        return { ok: false, failure: { kind: "unreadable", outcomeUnknown: true } };
      }
    }
    const envelope = errorEnvelope(text);
    return {
      ok: false,
      failure: Object.freeze({
        kind: "rejected" as const,
        status,
        code: envelope?.code ?? "UNCODED_ERROR",
        retryAfter: parseRetryAfter(response.headers.get("Retry-After"), Date.now()),
        details: envelope?.details ?? null,
      }),
    };
  }
}

function isRelativePath(path: string): boolean {
  return /^[A-Za-z0-9._~%/-]+$/.test(path) && !path.startsWith("/") && !/(^|\/)\.\.?(\/|$)/.test(path) && !/%(2e|2f|5c)/i.test(path);
}

/** `Retry-After` as delta seconds or an HTTP date; `null` when absent or unreadable. */
export function parseRetryAfter(value: string | null, now: number): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const date = Date.parse(trimmed);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - now) / 1000)) : null;
}

function errorEnvelope(text: string): { code: string | null; details: unknown } | null {
  try {
    const value: unknown = JSON.parse(text);
    const error = isRecord(value) ? value.error : null;
    if (!isRecord(error)) return null;
    return { code: typeof error.code === "string" ? error.code : null, details: error.details ?? null };
  } catch {
    return null;
  }
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("aborted"));
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("aborted"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Decoder helpers: each throws on a mismatch, which the transport reports as `unreadable`. */
export const read = {
  object(value: unknown): Record<string, unknown> {
    if (!isRecord(value)) throw new TypeError("object expected");
    return value;
  },
  string(value: unknown, pattern?: RegExp): string {
    if (typeof value !== "string" || (pattern && !pattern.test(value))) throw new TypeError("string expected");
    return value;
  },
  time(value: unknown): string {
    if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw new TypeError("time expected");
    return value;
  },
  oneOf<T extends string>(value: unknown, options: readonly T[]): T {
    if (typeof value !== "string" || !(options as readonly string[]).includes(value)) throw new TypeError("enum expected");
    return value as T;
  },
};

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
