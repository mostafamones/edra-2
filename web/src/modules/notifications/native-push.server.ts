import "@tanstack/react-start/server-only";

import type {
  ClaimedStudentDelivery,
  StudentPushOutcome,
  StudentPushProvider,
  StudentPushSender,
} from "./student-dispatch.server";
import type { StaffPushMessage, StaffPushSender } from "./staff-dispatch.server";

/**
 * Worker-compatible native push transport for Edra Student and the staff app:
 * - iOS APNs HTTP/2 token-based authentication (ES256 JWT via WebCrypto)
 * - Android FCM HTTP v1 API (RS256 service-account JWT -> OAuth2 access token via WebCrypto)
 *
 * Uses WebCrypto and standard `fetch` only, with fixed provider origins, no redirects,
 * bounded timeouts, and no logging of device tokens, secrets, or notification content.
 */

export const STUDENT_APNS_DEFAULT_BUNDLE_ID = "com.mostafamones.edra.student";
export const STUDENT_ANDROID_NOTIFICATION_CHANNEL = "edra-student-default";
export const STAFF_APNS_DEFAULT_BUNDLE_ID = "com.mostafamones.edra";
export const STAFF_ANDROID_NOTIFICATION_CHANNEL = "edra-staff-default";

const APNS_HOSTS = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
} as const;

const FCM_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const FCM_SEND_BASE = "https://fcm.googleapis.com/v1/projects";

const REQUEST_TIMEOUT_MS = 10_000;
const DELIVERY_TTL_SECONDS = 3600;
/** Apple requires reusing APNs provider JWTs for 20-60 minutes (45 min keeps a safe margin). */
const APNS_JWT_TTL_MS = 45 * 60 * 1000;
const FCM_TOKEN_REFRESH_MARGIN_MS = 60 * 1000;

const text = new TextEncoder();

export type ApnsEnvironment = keyof typeof APNS_HOSTS;

export type ApnsConfig = {
  teamId: string;
  keyId: string;
  privateKeyPem: string;
  privateKeyDer: Uint8Array;
  bundleId: string;
  environment: ApnsEnvironment;
};

export type FcmConfig = {
  projectId: string;
  clientEmail: string;
  privateKeyPem: string;
  privateKeyDer: Uint8Array;
};

export type NativePushConfig = {
  apns: ApnsConfig | null;
  fcm: FcmConfig | null;
};

export type NativePushOptions = {
  fetch?: typeof fetch;
  now?: () => number;
  /** Internal token cache container; defaults to an isolated per-sender cache. */
  cache?: NativePushTokenCache;
};

export type NativePushTokenCache = {
  apns?: { fingerprint: string; token: string; expiresAt: number };
  fcm?: { fingerprint: string; token: string; expiresAt: number };
  fcmInFlight?: { fingerprint: string; promise: Promise<FcmTokenResult> };
};

type FcmTokenResult =
  | { ok: true; token: string }
  | { ok: false; outcome: StudentPushOutcome };

const sharedProcessCache: NativePushTokenCache = {};

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeJwtJson(value: object): string {
  return base64url(text.encode(JSON.stringify(value)));
}

function decodeBase64(value: string): Uint8Array | null {
  const normalized = value.replace(/\s+/g, "");
  if (!normalized || normalized.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) return null;
  try {
    const binary = atob(normalized);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/**
 * Accepts PKCS#8 private keys as raw PEM, `\n`-escaped single-line PEM, or base64-encoded PEM.
 */
export function decodePkcs8PrivateKey(raw: string | undefined): { pem: string; der: Uint8Array } | null {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return null;

  let pem = trimmed;
  if (!pem.includes("-----BEGIN")) {
    const decoded = decodeBase64(pem);
    if (!decoded) return null;
    pem = new TextDecoder().decode(decoded);
  }
  pem = pem.replace(/\\n/g, "\n").trim();

  const match = /-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----/.exec(pem);
  if (!match) return null;

  const der = decodeBase64(match[1]);
  if (!der || der.length < 32) return null;
  return { pem, der };
}

/**
 * Which app an APNs configuration targets. Both apps share the Apple team and auth key
 * (`STUDENT_PUSH_APNS_TEAM_ID`/`KEY_ID`/`PRIVATE_KEY`); the topic and environment are per app.
 */
export type ApnsApp = { bundleIdVar: string; envVar: string; defaultBundleId: string };

const STUDENT_APNS_APP: ApnsApp = {
  bundleIdVar: "STUDENT_PUSH_APNS_BUNDLE_ID",
  envVar: "STUDENT_PUSH_APNS_ENV",
  defaultBundleId: STUDENT_APNS_DEFAULT_BUNDLE_ID,
};

export const STAFF_APNS_APP: ApnsApp = {
  bundleIdVar: "STAFF_PUSH_APNS_BUNDLE_ID",
  envVar: "STAFF_PUSH_APNS_ENV",
  defaultBundleId: STAFF_APNS_DEFAULT_BUNDLE_ID,
};

export function readApnsConfig(
  env: Record<string, string | undefined> = process.env,
  app: ApnsApp = STUDENT_APNS_APP,
): ApnsConfig | null {
  const teamId = env.STUDENT_PUSH_APNS_TEAM_ID?.trim() ?? "";
  const keyId = env.STUDENT_PUSH_APNS_KEY_ID?.trim() ?? "";
  const key = decodePkcs8PrivateKey(env.STUDENT_PUSH_APNS_PRIVATE_KEY);
  const rawBundleId = env[app.bundleIdVar]?.trim() ?? "";
  const rawEnv = env[app.envVar]?.trim().toLowerCase() ?? "";

  if (!/^[A-Z0-9]{10}$/i.test(teamId)) return null;
  if (!/^[A-Z0-9]{10}$/i.test(keyId)) return null;
  if (!key) return null;

  const bundleId = rawBundleId || app.defaultBundleId;
  if (!/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(bundleId)) return null;

  let environment: ApnsEnvironment;
  if (rawEnv === "" || rawEnv === "production") environment = "production";
  else if (rawEnv === "sandbox") environment = "sandbox";
  else return null;

  return {
    teamId,
    keyId,
    privateKeyPem: key.pem,
    privateKeyDer: key.der,
    bundleId,
    environment,
  };
}

export function readFcmConfig(env: Record<string, string | undefined> = process.env): FcmConfig | null {
  const projectId = env.STUDENT_PUSH_FCM_PROJECT_ID?.trim() ?? "";
  const clientEmail = env.STUDENT_PUSH_FCM_CLIENT_EMAIL?.trim() ?? "";
  const key = decodePkcs8PrivateKey(env.STUDENT_PUSH_FCM_PRIVATE_KEY);

  if (!/^[a-z0-9-]{1,128}$/i.test(projectId)) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail)) return null;
  if (!key) return null;

  return {
    projectId,
    clientEmail,
    privateKeyPem: key.pem,
    privateKeyDer: key.der,
  };
}

export function readNativePushConfig(
  env: Record<string, string | undefined> = process.env,
  app: ApnsApp = STUDENT_APNS_APP,
): NativePushConfig {
  return {
    apns: readApnsConfig(env, app),
    fcm: readFcmConfig(env),
  };
}

function parseRetryAfter(value: string | null, nowMs: number): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : Math.max(0, Math.ceil((parsed - nowMs) / 1000));
}

const ANNOUNCEMENT_DEEP_LINK =
  /^edra-student:\/\/announcements\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function safeDeepLink(deepLink: string): string {
  const trimmed = deepLink.trim();
  if (trimmed === "edra-student://notifications" || ANNOUNCEMENT_DEEP_LINK.test(trimmed)) {
    return trimmed;
  }
  return "edra-student://notifications";
}

export function buildApnsPayload(delivery: ClaimedStudentDelivery) {
  return {
    aps: {
      alert: {
        title: delivery.title,
        ...(delivery.academyName ? { subtitle: delivery.academyName } : {}),
        body: delivery.body,
      },
      sound: "default",
    },
    deepLink: safeDeepLink(delivery.deepLink),
    category: delivery.category,
    academyName: delivery.academyName,
  };
}

export function buildFcmPayload(delivery: ClaimedStudentDelivery) {
  return {
    message: {
      token: delivery.token,
      notification: {
        title: delivery.title,
        body: delivery.body,
      },
      data: {
        deepLink: safeDeepLink(delivery.deepLink),
        category: delivery.category,
        academyName: delivery.academyName,
      },
      android: {
        priority: "HIGH" as const,
        ttl: `${DELIVERY_TTL_SECONDS}s`,
        notification: {
          channel_id: STUDENT_ANDROID_NOTIFICATION_CHANNEL,
        },
      },
    },
  };
}

/** Signs an APNs ES256 provider JWT using WebCrypto (raw r||s IEEE P1363 signature). */
export async function signApnsJwt(config: ApnsConfig, nowMs: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "pkcs8",
    config.privateKeyDer as BufferSource,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const unsigned = `${encodeJwtJson({ alg: "ES256", kid: config.keyId })}.${encodeJwtJson({
    iss: config.teamId,
    iat: Math.floor(nowMs / 1000),
  })}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, text.encode(unsigned)),
  );
  return `${unsigned}.${base64url(signature)}`;
}

/** Signs a Google OAuth2 RS256 service-account JWT assertion for FCM HTTP v1. */
export async function signFcmServiceAccountJwt(config: FcmConfig, nowMs: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "pkcs8",
    config.privateKeyDer as BufferSource,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const iat = Math.floor(nowMs / 1000);
  const unsigned = `${encodeJwtJson({ alg: "RS256", typ: "JWT" })}.${encodeJwtJson({
    iss: config.clientEmail,
    sub: config.clientEmail,
    aud: FCM_TOKEN_URL,
    scope: FCM_SCOPE,
    iat,
    exp: iat + 3600,
  })}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, text.encode(unsigned)),
  );
  return `${unsigned}.${base64url(signature)}`;
}

async function getApnsJwt(config: ApnsConfig, cache: NativePushTokenCache, nowMs: number): Promise<string> {
  const fingerprint = `${config.teamId}:${config.keyId}:${config.environment}:${config.privateKeyPem}`;
  if (cache.apns && cache.apns.fingerprint === fingerprint && cache.apns.expiresAt > nowMs) {
    return cache.apns.token;
  }
  const token = await signApnsJwt(config, nowMs);
  cache.apns = { fingerprint, token, expiresAt: nowMs + APNS_JWT_TTL_MS };
  return token;
}

async function getFcmAccessToken(
  config: FcmConfig,
  cache: NativePushTokenCache,
  send: typeof fetch,
  now: () => number,
): Promise<FcmTokenResult> {
  const nowMs = now();
  const fingerprint = `${config.projectId}:${config.clientEmail}:${config.privateKeyPem}`;
  if (cache.fcm && cache.fcm.fingerprint === fingerprint && cache.fcm.expiresAt > nowMs) {
    return { ok: true, token: cache.fcm.token };
  }
  if (cache.fcmInFlight && cache.fcmInFlight.fingerprint === fingerprint) {
    return cache.fcmInFlight.promise;
  }

  const promise = (async (): Promise<FcmTokenResult> => {
    let assertion: string;
    try {
      assertion = await signFcmServiceAccountJwt(config, now());
    } catch {
      return { ok: false, outcome: { outcome: "failed", status: null, retryAfter: null } };
    }

    try {
      const response = await send(FCM_TOKEN_URL, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion,
        }).toString(),
      });
      const status = response.status;
      if (status < 200 || status >= 300) {
        const retryAfter = parseRetryAfter(response.headers.get("retry-after"), now());
        await response.body?.cancel().catch(() => undefined);
        if (status === 429 || status >= 500) {
          return { ok: false, outcome: { outcome: "retry", status, retryAfter } };
        }
        return { ok: false, outcome: { outcome: "failed", status, retryAfter: null } };
      }

      const payload = (await response.json().catch(() => null)) as { access_token?: unknown; expires_in?: unknown } | null;
      const token = typeof payload?.access_token === "string" ? payload.access_token : "";
      if (!token) {
        return { ok: false, outcome: { outcome: "retry", status, retryAfter: null } };
      }
      const expiresInSec = typeof payload?.expires_in === "number" && Number.isFinite(payload.expires_in) && payload.expires_in > 0
        ? payload.expires_in
        : 3600;
      const ttlMs = Math.max(0, expiresInSec * 1000 - FCM_TOKEN_REFRESH_MARGIN_MS);
      cache.fcm = { fingerprint, token, expiresAt: now() + ttlMs };
      return { ok: true, token };
    } catch {
      return { ok: false, outcome: { outcome: "retry", status: null, retryAfter: null } };
    }
  })().finally(() => {
    if (cache.fcmInFlight?.fingerprint === fingerprint) {
      cache.fcmInFlight = undefined;
    }
  });

  cache.fcmInFlight = { fingerprint, promise };
  return promise;
}

/** What the transport needs besides the provider payload. */
type NativeTarget = { token: string; collapseId: string };

async function sendApnsDelivery(
  delivery: NativeTarget,
  payload: object,
  config: ApnsConfig,
  cache: NativePushTokenCache,
  send: typeof fetch,
  now: () => number,
): Promise<StudentPushOutcome> {
  // APNs device tokens are hexadecimal strings; reject malformed tokens before making a request.
  if (!/^[0-9a-fA-F]{32,512}$/.test(delivery.token)) {
    return { outcome: "failed", status: null, retryAfter: null };
  }

  let jwt: string;
  try {
    jwt = await getApnsJwt(config, cache, now());
  } catch {
    return { outcome: "failed", status: null, retryAfter: null };
  }

  const url = `${APNS_HOSTS[config.environment]}/3/device/${encodeURIComponent(delivery.token)}`;
  const expiration = Math.floor(now() / 1000) + DELIVERY_TTL_SECONDS;

  try {
    const response = await send(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        authorization: `bearer ${jwt}`,
        "apns-topic": config.bundleId,
        "apns-push-type": "alert",
        "apns-priority": "10",
        "apns-expiration": String(expiration),
        "apns-collapse-id": delivery.collapseId,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const status = response.status;
    if (status >= 200 && status < 300) {
      await response.body?.cancel().catch(() => undefined);
      return { outcome: "sent", status, retryAfter: null };
    }

    const retryAfter = parseRetryAfter(response.headers.get("retry-after"), now());
    const errorBody = (await response.json().catch(() => null)) as { reason?: unknown } | null;
    const reason = typeof errorBody?.reason === "string" ? errorBody.reason : null;

    if (status === 410 || (status === 400 && (reason === "BadDeviceToken" || reason === "Unregistered"))) {
      return { outcome: "gone", status, retryAfter: null };
    }
    if (status === 403 && (reason === "ExpiredProviderToken" || reason === "InvalidProviderToken")) {
      if (cache.apns?.token === jwt) cache.apns = undefined;
      return { outcome: reason === "ExpiredProviderToken" ? "retry" : "failed", status, retryAfter: null };
    }
    if (status === 429 || status >= 500) {
      return { outcome: "retry", status, retryAfter };
    }
    return { outcome: "failed", status, retryAfter: null };
  } catch {
    return { outcome: "retry", status: null, retryAfter: null };
  }
}

type FcmErrorPayload = {
  error?: {
    message?: unknown;
    status?: unknown;
    details?: Array<{ errorCode?: unknown }>;
  };
};

function extractFcmError(payload: FcmErrorPayload | null): { code: string | null; status: string | null; message: string } {
  const details = Array.isArray(payload?.error?.details) ? payload.error.details : [];
  let code: string | null = null;
  for (const detail of details) {
    if (typeof detail?.errorCode === "string") {
      code = detail.errorCode;
      break;
    }
  }
  const status = typeof payload?.error?.status === "string" ? payload.error.status : null;
  const message = typeof payload?.error?.message === "string" ? payload.error.message : "";
  return { code, status, message };
}

async function sendFcmDelivery(
  payload: object,
  config: FcmConfig,
  cache: NativePushTokenCache,
  send: typeof fetch,
  now: () => number,
): Promise<StudentPushOutcome> {
  const auth = await getFcmAccessToken(config, cache, send, now);
  if (!auth.ok) return auth.outcome;

  const url = `${FCM_SEND_BASE}/${encodeURIComponent(config.projectId)}/messages:send`;

  try {
    const response = await send(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        authorization: `Bearer ${auth.token}`,
        "content-type": "application/json; charset=utf-8",
      },
      body: JSON.stringify(payload),
    });

    const status = response.status;
    if (status >= 200 && status < 300) {
      await response.body?.cancel().catch(() => undefined);
      return { outcome: "sent", status, retryAfter: null };
    }

    const retryAfter = parseRetryAfter(response.headers.get("retry-after"), now());
    const errorPayload = (await response.json().catch(() => null)) as FcmErrorPayload | null;
    const { code, status: errorStatus, message } = extractFcmError(errorPayload);

    if (code === "UNREGISTERED") {
      return { outcome: "gone", status, retryAfter: null };
    }
    // Only treat 404 as an unregistered token when the response identifies a token problem,
    // so a misconfigured project ID cannot delete valid student device registrations.
    if (status === 404 && errorStatus === "NOT_FOUND" && /unregistered|not registered|registration token/i.test(message)) {
      return { outcome: "gone", status, retryAfter: null };
    }
    if (status === 400 && code === "INVALID_ARGUMENT" && /registration token/i.test(message)) {
      return { outcome: "gone", status, retryAfter: null };
    }
    if (status === 401) {
      if (cache.fcm?.token === auth.token) cache.fcm = undefined;
      return { outcome: "retry", status, retryAfter: null };
    }
    if (status === 429 || status >= 500 || code === "QUOTA_EXCEEDED" || code === "UNAVAILABLE" || code === "INTERNAL") {
      return { outcome: "retry", status, retryAfter };
    }
    return { outcome: "failed", status, retryAfter: null };
  } catch {
    return { outcome: "retry", status: null, retryAfter: null };
  }
}

/** Creates a `StudentPushSender` from explicit APNs/FCM configuration (isolated cache by default). */
export function createNativeStudentPushSender(
  config: NativePushConfig,
  options: NativePushOptions = {},
): StudentPushSender {
  const providers: StudentPushProvider[] = [
    ...(config.apns ? (["apns"] as const) : []),
    ...(config.fcm ? (["fcm"] as const) : []),
  ];
  const configured = providers.length > 0;
  const send = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const cache = options.cache ?? {};

  return {
    configured,
    providers,
    async send(delivery: ClaimedStudentDelivery): Promise<StudentPushOutcome> {
      if (delivery.provider === "apns") {
        if (delivery.platform !== "ios" || !config.apns) {
          return { outcome: "skipped", status: null, retryAfter: null };
        }
        return sendApnsDelivery({ token: delivery.token, collapseId: delivery.deliveryId }, buildApnsPayload(delivery), config.apns, cache, send, now);
      }
      if (delivery.provider === "fcm") {
        if (delivery.platform !== "android" || !config.fcm) {
          return { outcome: "skipped", status: null, retryAfter: null };
        }
        return sendFcmDelivery(buildFcmPayload(delivery), config.fcm, cache, send, now);
      }
      return { outcome: "skipped", status: null, retryAfter: null };
    },
  };
}

/**
 * Production `StudentPushSender` configured from server-only Worker/Node environment variables.
 * Uses a shared process-level token cache to honor APNs JWT reuse limits and reuse FCM OAuth tokens.
 */
export function createStudentPushSenderFromEnv(
  env: Record<string, string | undefined> = process.env,
  options: Omit<NativePushOptions, "cache"> = {},
): StudentPushSender {
  const config = readNativePushConfig(env);
  return createNativeStudentPushSender(config, {
    ...options,
    cache: env === process.env ? sharedProcessCache : {},
  });
}

/** Clears shared process-level provider token caches (intended for tests). */
export function clearNativePushTokenCache(): void {
  sharedProcessCache.apns = undefined;
  sharedProcessCache.fcm = undefined;
  sharedProcessCache.fcmInFlight = undefined;
}

/** Opening data for a staff app notification: the app opens the concern after rechecking access. */
function staffData(message: StaffPushMessage): Record<string, string> {
  return {
    type: "concern",
    kind: message.kind,
    academyId: message.academyId,
    concernId: message.concernId,
    notificationId: message.notificationId,
    ...(message.messageId ? { messageId: message.messageId } : {}),
  };
}

/** One notification per concern on the device, replaced by newer activity (the web push `tag`). */
function staffCollapseKey(message: StaffPushMessage): string {
  return `concern:${message.concernId}`;
}

export function buildStaffApnsPayload(message: StaffPushMessage) {
  return {
    aps: {
      alert: { title: message.title, body: message.body },
      sound: "default",
      "thread-id": staffCollapseKey(message),
    },
    ...staffData(message),
  };
}

export function buildStaffFcmPayload(message: StaffPushMessage) {
  return {
    message: {
      token: message.token,
      notification: { title: message.title, body: message.body },
      data: staffData(message),
      android: {
        priority: "HIGH" as const,
        ttl: `${DELIVERY_TTL_SECONDS}s`,
        notification: {
          channel_id: STAFF_ANDROID_NOTIFICATION_CHANNEL,
          tag: staffCollapseKey(message),
        },
      },
    },
  };
}

/** Staff app sender over the same APNs/FCM transport (topic `STAFF_PUSH_APNS_BUNDLE_ID`, channel `edra-staff-default`). */
export function createNativeStaffPushSender(config: NativePushConfig, options: NativePushOptions = {}): StaffPushSender {
  const providers: StudentPushProvider[] = [
    ...(config.apns ? (["apns"] as const) : []),
    ...(config.fcm ? (["fcm"] as const) : []),
  ];
  const send = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const cache = options.cache ?? {};

  return {
    configured: providers.length > 0,
    providers,
    async send(message: StaffPushMessage): Promise<StudentPushOutcome> {
      if (message.provider === "apns" && message.platform === "ios" && config.apns) {
        return sendApnsDelivery({ token: message.token, collapseId: staffCollapseKey(message) }, buildStaffApnsPayload(message), config.apns, cache, send, now);
      }
      if (message.provider === "fcm" && message.platform === "android" && config.fcm) {
        return sendFcmDelivery(buildStaffFcmPayload(message), config.fcm, cache, send, now);
      }
      return { outcome: "skipped", status: null, retryAfter: null };
    },
  };
}

/**
 * Production staff sender from server-only bindings: the student APNs team/key and FCM service account,
 * with `STAFF_PUSH_APNS_BUNDLE_ID`/`STAFF_PUSH_APNS_ENV`. Shares the process token cache (APNs provider
 * JWTs are per team and key, not per topic). Unconfigured providers fail closed.
 */
export function createStaffPushSenderFromEnv(
  env: Record<string, string | undefined> = process.env,
  options: Omit<NativePushOptions, "cache"> = {},
): StaffPushSender {
  return createNativeStaffPushSender(readNativePushConfig(env, STAFF_APNS_APP), {
    ...options,
    cache: env === process.env ? sharedProcessCache : {},
  });
}
