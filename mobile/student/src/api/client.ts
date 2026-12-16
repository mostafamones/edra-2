import { AuthFailure, type AuthAuthority } from "../auth/authority.ts";
import { linkSignals, type AccountScope } from "../core/scope.ts";

/** A backend error response: stable code, message, request id, Retry-After and raw `error.details`. */
export type ApiFailure = Readonly<{
  status: number;
  code: string;
  message: string;
  requestId: string | null;
  retryAfter: number | null;
  details: unknown;
}>;

/** Client-assigned codes when the server sent no stable code. */
export const UNREADABLE_RESPONSE = "UNREADABLE_RESPONSE";
export const UNCODED_ERROR = "UNCODED_ERROR";

/**
 * - `unauthenticated`: definitive (rejected session, or a second 401 after one forced refresh).
 * - `forbidden`: 403; the account lacks authority for this academy/item. Clear the protected data.
 * - `network`: no usable response, a timeout or a token that can't be obtained right now. Credentials stay.
 * - `rejected`: any other non-2xx, with a parsed `ApiFailure`.
 * - `unreadable`: a 2xx whose body couldn't be decoded. A write may have committed.
 * - `cancelled`: the caller's signal aborted, the account scope ended or the authority discarded a refresh.
 *   Not a failure to report.
 */
export type ApiErrorKind = "unauthenticated" | "forbidden" | "network" | "rejected" | "unreadable" | "cancelled";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly failure: ApiFailure | null;
  /**
   * True when a mutation may have reached the server (it was sent and no response was read, or the 2xx was
   * unreadable). Never infer success or failure: reconcile with trusted status, then retry with the same
   * idempotency key and payload.
   */
  readonly outcomeUnknown: boolean;

  constructor(kind: ApiErrorKind, options: { failure?: ApiFailure | null; outcomeUnknown?: boolean; message?: string } = {}) {
    super(options.message ?? options.failure?.message ?? kind);
    this.name = "ApiError";
    this.kind = kind;
    this.failure = options.failure ?? null;
    this.outcomeUnknown = options.outcomeUnknown ?? false;
  }
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export type ApiClientOptions = {
  /** Public API origin, e.g. `https://edra.example`. Paths are relative to it (`api/v1/...`). */
  origin: string;
  auth: Pick<AuthAuthority, "accessToken">;
  fetch: Fetch;
  /** UUID source for X-Request-Id and idempotency keys (inject `expo-crypto`'s `randomUUID`). */
  newId: () => string;
  /** Called once per definitive `unauthenticated` result; the session decides whether the scope is current. */
  onUnauthenticated?: (scope: AccountScope) => void;
  /** Whole-request timeout. A timeout is `network`, never `cancelled`. */
  timeoutMs?: number;
};

export type Query = Readonly<Record<string, string | number | boolean | null | undefined>>;

export type RequestOptions<T> = {
  /** The signed-in account that owns the request. A request never outlives or crosses its account. */
  scope: AccountScope;
  signal?: AbortSignal;
  query?: Query;
  /** Validates the parsed 2xx JSON; throwing makes the response `unreadable`. Defaults to an unchecked cast. */
  decode?: (json: unknown) => T;
};

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * Created once per logical user action and reused, with the identical payload, for every retry of that
 * action. A changed payload needs a new key.
 */
export type IdempotencyKey = string & { readonly __idempotencyKey: unique symbol };

const SAFE_SEGMENT = /^[A-Za-z0-9._~-]+$/;

/**
 * Builds a relative API path from literal and dynamic segments. Every segment is percent-encoded, and dot
 * segments are rejected, so a substituted identifier can't escape its resource or the API origin.
 */
export function apiPath(...segments: readonly (string | number)[]): string {
  return segments
    .map((segment) => {
      const value = String(segment);
      if (!value || value === "." || value === "..") throw new ApiError("rejected", { message: "Invalid path segment." });
      return SAFE_SEGMENT.test(value) ? value : encodeURIComponent(value);
    })
    .join("/");
}

/**
 * Bearer-only HTTP transport for the Edra API: no cookies (mixed credentials are rejected server-side),
 * the current token per request, and one forced refresh + retry after an actual 401 that reuses the method,
 * body and Idempotency-Key. Concurrent forced refreshes for the same `AccountScope` share one call so a
 * rotating refresh token is not spent twice; a refresh started for one scope is never reused by another, so
 * its token or rejection can't reach a later account. Never retries anything else automatically.
 */
export class ApiClient {
  private readonly options: ApiClientOptions;
  /** In-flight forced refresh per exact scope object. Entries leave when they settle (identity-checked). */
  private readonly refreshes = new WeakMap<AccountScope, Promise<string>>();

  constructor(options: ApiClientOptions) {
    this.options = options;
  }

  /** A fresh key for one logical mutation. Keep it with the pending action until its outcome is known. */
  newIdempotencyKey(): IdempotencyKey {
    return this.options.newId() as IdempotencyKey;
  }

  get<T>(path: string, options: RequestOptions<T>): Promise<T> {
    return this.request("GET", path, undefined, null, options);
  }

  /** `idempotencyKey` is required for writes; pass `null` only for read-only POSTs (search, previews). */
  post<T>(path: string, body: unknown, idempotencyKey: IdempotencyKey | null, options: RequestOptions<T>): Promise<T> {
    return this.request("POST", path, body, idempotencyKey, options);
  }

  /**
   * `null` only where the contract has its own retry identity instead of an Idempotency-Key (progress
   * checkpoints carry a per-session `sequence`).
   */
  put<T>(path: string, body: unknown, idempotencyKey: IdempotencyKey | null, options: RequestOptions<T>): Promise<T> {
    return this.request("PUT", path, body, idempotencyKey, options);
  }

  patch<T>(path: string, body: unknown, idempotencyKey: IdempotencyKey, options: RequestOptions<T>): Promise<T> {
    return this.request("PATCH", path, body, idempotencyKey, options);
  }

  delete<T>(path: string, idempotencyKey: IdempotencyKey, options: RequestOptions<T>): Promise<T> {
    return this.request("DELETE", path, undefined, idempotencyKey, options);
  }

  private async request<T>(
    method: Method,
    path: string,
    body: unknown,
    idempotencyKey: string | null,
    options: RequestOptions<T>,
  ): Promise<T> {
    const { scope } = options;
    const url = this.url(path, options.query);
    const encoded = body === undefined ? undefined : encode(body);
    const headers: Record<string, string> = idempotencyKey === null ? {} : { "Idempotency-Key": idempotencyKey };
    const linked = linkSignals(scope.signal, options.signal);
    const call = { method, url, body: encoded, headers, signal: linked.signal, decode: options.decode };
    try {
      try {
        return await this.send(call, scope, false);
      } catch (error) {
        // Only an actual 401 earns the retry; a rejected session never does.
        if (!(error instanceof ApiError && error.kind === "unauthenticated" && error.failure?.status === 401)) throw error;
        return await this.send(call, scope, true);
      }
    } catch (error) {
      const result =
        error instanceof ApiError ? error : new ApiError(linked.signal.aborted ? "cancelled" : "network");
      if (result.kind === "unauthenticated" && scope.isActive) this.options.onUnauthenticated?.(scope);
      throw result;
    } finally {
      linked.dispose();
    }
  }

  private async send<T>(
    call: {
      method: Method;
      url: string;
      body: string | undefined;
      headers: Record<string, string>;
      signal: AbortSignal;
      decode?: (json: unknown) => T;
    },
    scope: AccountScope,
    forceRefresh: boolean,
  ): Promise<T> {
    const { signal } = call;
    if (signal.aborted) throw new ApiError("cancelled");

    let bearer: string;
    try {
      bearer = await untilAborted(this.token(scope, forceRefresh), signal);
    } catch (error) {
      if (signal.aborted) throw new ApiError("cancelled");
      const kind = error instanceof AuthFailure ? error.kind : "unavailable";
      // Only a definitive rejection means signed out; an unreachable auth service keeps the credentials.
      if (kind === "signedOut") throw new ApiError("unauthenticated");
      throw new ApiError(kind === "cancelled" ? "cancelled" : "network");
    }
    // The account may have changed while the token was obtained: never send its token for another scope.
    if (!scope.isActive) throw new ApiError("cancelled");

    const headers: Record<string, string> = {
      ...call.headers,
      Authorization: `Bearer ${bearer}`,
      Accept: "application/json",
      "X-Request-Id": this.options.newId(),
    };
    if (call.body !== undefined) headers["Content-Type"] = "application/json";

    const mutation = call.method !== "GET";
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.options.timeoutMs ?? 20_000);
    let status: number;
    let retryAfterHeader: string | null;
    let text: string;
    try {
      const response = await this.options.fetch(call.url, {
        method: call.method,
        headers,
        body: call.body,
        credentials: "omit",
        redirect: "error",
        signal: controller.signal,
      });
      status = response.status;
      retryAfterHeader = response.headers.get("Retry-After");
      text = await response.text();
    } catch {
      // A sent mutation may have committed even if the caller cancelled or the response was lost.
      if (signal.aborted && !timedOut) throw new ApiError("cancelled", { outcomeUnknown: mutation });
      throw new ApiError("network", { outcomeUnknown: mutation });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
    // A late response for an ended account (or a cancelled caller) must not commit anywhere.
    if (signal.aborted) throw new ApiError("cancelled", { outcomeUnknown: mutation && status >= 200 && status < 300 });

    if (status >= 200 && status < 300) {
      if (status === 204 || text === "") return undefined as T;
      try {
        const json: unknown = JSON.parse(text);
        return call.decode ? call.decode(json) : (json as T);
      } catch {
        throw new ApiError("unreadable", {
          message: "Unexpected response from the server.",
          outcomeUnknown: mutation,
          failure: failure(status, UNREADABLE_RESPONSE, "Unexpected response from the server.", null, null),
        });
      }
    }

    const envelope = errorBody(text);
    const message = envelope?.message ?? `Server error (${status}).`;
    const retryAfter = retryAfterHeader !== null && /^\d+$/.test(retryAfterHeader.trim()) ? Number(retryAfterHeader) : null;
    const parsed = failure(
      status,
      envelope?.code ?? UNCODED_ERROR,
      message,
      envelope?.requestId ?? null,
      retryAfter,
      envelope?.code ? envelope.details : null,
    );
    if (status === 401) throw new ApiError("unauthenticated", { failure: parsed });
    if (status === 403) throw new ApiError("forbidden", { failure: parsed });
    throw new ApiError("rejected", { failure: parsed });
  }

  private token(scope: AccountScope, forceRefresh: boolean): Promise<string> {
    if (!forceRefresh) return this.options.auth.accessToken(false);
    if (!scope.isActive) return Promise.reject(new AuthFailure("cancelled"));
    const existing = this.refreshes.get(scope);
    if (existing) return existing;
    const refresh: Promise<string> = Promise.resolve()
      .then(() => this.options.auth.accessToken(true))
      .finally(() => {
        // Only remove this refresh: a later one for the same scope may already own the slot.
        if (this.refreshes.get(scope) === refresh) this.refreshes.delete(scope);
      });
    this.refreshes.set(scope, refresh);
    return refresh;
  }

  private url(path: string, query: Query | undefined): string {
    // Relative paths only: an absolute URL, scheme-relative path, dot segment or query in the path could
    // send the bearer token somewhere other than the configured origin.
    if (!/^[A-Za-z0-9._~%/-]+$/.test(path) || path.startsWith("/") || /(^|\/)\.\.?(\/|$)/.test(path) || /%(2e|2f|5c)/i.test(path)) {
      throw new ApiError("rejected", { message: "Invalid API path." });
    }
    let url = `${this.options.origin.replace(/\/+$/, "")}/${path}`;
    const params = Object.entries(query ?? {}).filter(([, value]) => value !== undefined && value !== null);
    if (params.length) {
      url += `?${params.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join("&")}`;
    }
    return url;
  }
}

function failure(
  status: number,
  code: string,
  message: string,
  requestId: string | null,
  retryAfter: number | null,
  details: unknown = null,
): ApiFailure {
  return Object.freeze({ status, code, message, requestId, retryAfter, details });
}

function encode(body: unknown): string {
  try {
    const json = JSON.stringify(body);
    if (json !== undefined) return json;
  } catch {}
  throw new ApiError("rejected", { message: "Couldn't encode the request." });
}

/** Settles with `promise`, or rejects as soon as `signal` aborts without cancelling the shared work. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new ApiError("cancelled"));
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

function errorBody(text: string): { message: string; code: string | null; requestId: string | null; details: unknown } | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const error = isRecord(value) ? value.error : null;
  if (!isRecord(error) || typeof error.message !== "string") return null;
  return {
    message: error.message,
    code: typeof error.code === "string" ? error.code : null,
    requestId: typeof error.request_id === "string" ? error.request_id : null,
    details: error.details ?? null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
