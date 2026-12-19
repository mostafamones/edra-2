import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

const {
  STUDENT_ANDROID_NOTIFICATION_CHANNEL,
  STUDENT_APNS_DEFAULT_BUNDLE_ID,
  buildApnsPayload,
  buildFcmPayload,
  clearNativePushTokenCache,
  createNativeStudentPushSender,
  createStudentPushSenderFromEnv,
  decodePkcs8PrivateKey,
  readApnsConfig,
  readFcmConfig,
  readNativePushConfig,
  signApnsJwt,
  signFcmServiceAccountJwt,
} = await import("./native-push.server");
import type { ClaimedStudentDelivery } from "./student-dispatch.server";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64urlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function toPem(der: ArrayBuffer): string {
  const b64 = bytesToBase64(new Uint8Array(der)).match(/.{1,64}/g)?.join("\n") ?? "";
  return `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`;
}

async function generateApnsKeyMaterial() {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const pem = toPem(der.buffer);
  return { pair, der, pem };
}

async function generateFcmKeyMaterial() {
  const pair = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const pem = toPem(der.buffer);
  return { pair, der, pem };
}

const VALID_APNS_TOKEN = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const ACADEMY_ID = "8f1d2c3b-1111-4222-8333-444455556666";
const ANN_ID = "9f1d2c3b-1111-4222-8333-444455556666";

function apnsDelivery(overrides: Partial<ClaimedStudentDelivery> = {}): ClaimedStudentDelivery {
  return {
    deliveryId: "11111111-1111-4111-8111-111111111111",
    platform: "ios",
    provider: "apns",
    token: VALID_APNS_TOKEN,
    category: "announcements",
    title: "Room change",
    body: "Meet in Room 3",
    academyName: "Newton Academy",
    deepLink: `edra-student://announcements/${ACADEMY_ID}/${ANN_ID}`,
    ...overrides,
  };
}

function fcmDelivery(overrides: Partial<ClaimedStudentDelivery> = {}): ClaimedStudentDelivery {
  return {
    deliveryId: "22222222-2222-4222-8222-222222222222",
    platform: "android",
    provider: "fcm",
    token: "fcm_token_example_1234567890abcdef",
    category: "exams",
    title: "Forces exam",
    body: "Your result is ready.",
    academyName: "Newton Academy",
    deepLink: "edra-student://notifications",
    ...overrides,
  };
}

function jsonResponse(body: unknown, status: number, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

let apnsKey: Awaited<ReturnType<typeof generateApnsKeyMaterial>>;
let fcmKey: Awaited<ReturnType<typeof generateFcmKeyMaterial>>;

beforeEach(async () => {
  clearNativePushTokenCache();
  apnsKey ??= await generateApnsKeyMaterial();
  fcmKey ??= await generateFcmKeyMaterial();
});

describe("native push config and key decoding", () => {
  it("decodes raw PEM, escaped single-line PEM, and base64-encoded PEM", () => {
    const escaped = apnsKey.pem.replace(/\n/g, "\\n");
    const encoded = bytesToBase64(textEncoder.encode(apnsKey.pem));

    expect(decodePkcs8PrivateKey(apnsKey.pem)?.der).toEqual(apnsKey.der);
    expect(decodePkcs8PrivateKey(escaped)?.der).toEqual(apnsKey.der);
    expect(decodePkcs8PrivateKey(encoded)?.der).toEqual(apnsKey.der);
    expect(decodePkcs8PrivateKey("")).toBeNull();
    expect(decodePkcs8PrivateKey("not-a-key")).toBeNull();
    expect(decodePkcs8PrivateKey("-----BEGIN PRIVATE KEY-----\nshort\n-----END PRIVATE KEY-----")).toBeNull();
  });

  it("parses APNs and FCM configs with safe defaults and fails closed on invalid values", () => {
    const apns = readApnsConfig({
      STUDENT_PUSH_APNS_TEAM_ID: "TEAM123456",
      STUDENT_PUSH_APNS_KEY_ID: "KEY1234567",
      STUDENT_PUSH_APNS_PRIVATE_KEY: bytesToBase64(textEncoder.encode(apnsKey.pem)),
    });
    expect(apns).toMatchObject({
      teamId: "TEAM123456",
      keyId: "KEY1234567",
      bundleId: STUDENT_APNS_DEFAULT_BUNDLE_ID,
      environment: "production",
    });

    expect(readApnsConfig({
      STUDENT_PUSH_APNS_TEAM_ID: "TEAM123456",
      STUDENT_PUSH_APNS_KEY_ID: "KEY1234567",
      STUDENT_PUSH_APNS_PRIVATE_KEY: apnsKey.pem,
      STUDENT_PUSH_APNS_ENV: "staging",
    })).toBeNull();

    expect(readApnsConfig({
      STUDENT_PUSH_APNS_TEAM_ID: "short",
      STUDENT_PUSH_APNS_KEY_ID: "KEY1234567",
      STUDENT_PUSH_APNS_PRIVATE_KEY: apnsKey.pem,
    })).toBeNull();

    expect(readFcmConfig({
      STUDENT_PUSH_FCM_PROJECT_ID: "edra-student-prod",
      STUDENT_PUSH_FCM_CLIENT_EMAIL: "push@edra-student-prod.iam.gserviceaccount.com",
      STUDENT_PUSH_FCM_PRIVATE_KEY: fcmKey.pem,
    })).toMatchObject({
      projectId: "edra-student-prod",
      clientEmail: "push@edra-student-prod.iam.gserviceaccount.com",
    });

    expect(readFcmConfig({
      STUDENT_PUSH_FCM_PROJECT_ID: "invalid/project",
      STUDENT_PUSH_FCM_CLIENT_EMAIL: "push@edra-student-prod.iam.gserviceaccount.com",
      STUDENT_PUSH_FCM_PRIVATE_KEY: fcmKey.pem,
    })).toBeNull();

    expect(readNativePushConfig({})).toEqual({ apns: null, fcm: null });
  });
});

describe("native push payloads and deep link allowlist", () => {
  it("builds contract-compliant APNs and FCM payloads and blocks disallowed deep links", () => {
    const blocked = buildApnsPayload(apnsDelivery({
      deepLink: "edra-student://academic-notes/123",
    }));
    expect(blocked.deepLink).toBe("edra-student://notifications");
    expect(blocked.aps).toEqual({
      alert: {
        title: "Room change",
        subtitle: "Newton Academy",
        body: "Meet in Room 3",
      },
      sound: "default",
    });
    expect(JSON.stringify(blocked)).not.toContain(VALID_APNS_TOKEN);

    const external = buildFcmPayload(fcmDelivery({
      deepLink: "https://evil.example/phish",
    }));
    expect(external.message.data.deepLink).toBe("edra-student://notifications");
    expect(external.message.android.notification.channel_id).toBe(STUDENT_ANDROID_NOTIFICATION_CHANNEL);
    expect(external.message.android.priority).toBe("HIGH");
    expect(external.message.data).toEqual({
      deepLink: "edra-student://notifications",
      category: "exams",
      academyName: "Newton Academy",
    });

    const allowed = buildFcmPayload(fcmDelivery({
      deepLink: `edra-student://announcements/${ACADEMY_ID}/${ANN_ID}`,
    }));
    expect(allowed.message.data.deepLink).toBe(`edra-student://announcements/${ACADEMY_ID}/${ANN_ID}`);
  });
});

describe("native push WebCrypto JWT signing", () => {
  it("signs verifiable APNs ES256 provider JWTs", async () => {
    const config = readApnsConfig({
      STUDENT_PUSH_APNS_TEAM_ID: "TEAM123456",
      STUDENT_PUSH_APNS_KEY_ID: "KEY1234567",
      STUDENT_PUSH_APNS_PRIVATE_KEY: apnsKey.pem,
      STUDENT_PUSH_APNS_ENV: "sandbox",
    })!;
    const jwt = await signApnsJwt(config, 1_700_000_000_000);
    const [headerB64, payloadB64, sigB64] = jwt.split(".");
    const header = JSON.parse(textDecoder.decode(base64urlToBytes(headerB64)));
    const payload = JSON.parse(textDecoder.decode(base64urlToBytes(payloadB64)));

    expect(header).toEqual({ alg: "ES256", kid: "KEY1234567" });
    expect(payload).toEqual({ iss: "TEAM123456", iat: 1_700_000_000 });

    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      apnsKey.pair.publicKey,
      base64urlToBytes(sigB64) as BufferSource,
      textEncoder.encode(`${headerB64}.${payloadB64}`),
    );
    expect(valid).toBe(true);
  });

  it("signs verifiable FCM RS256 service-account JWT assertions", async () => {
    const config = readFcmConfig({
      STUDENT_PUSH_FCM_PROJECT_ID: "edra-student-prod",
      STUDENT_PUSH_FCM_CLIENT_EMAIL: "push@edra-student-prod.iam.gserviceaccount.com",
      STUDENT_PUSH_FCM_PRIVATE_KEY: fcmKey.pem,
    })!;
    const jwt = await signFcmServiceAccountJwt(config, 1_700_000_000_000);
    const [headerB64, payloadB64, sigB64] = jwt.split(".");
    const header = JSON.parse(textDecoder.decode(base64urlToBytes(headerB64)));
    const payload = JSON.parse(textDecoder.decode(base64urlToBytes(payloadB64)));

    expect(header).toEqual({ alg: "RS256", typ: "JWT" });
    expect(payload).toMatchObject({
      iss: "push@edra-student-prod.iam.gserviceaccount.com",
      sub: "push@edra-student-prod.iam.gserviceaccount.com",
      aud: "https://oauth2.googleapis.com/token",
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    });

    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      fcmKey.pair.publicKey,
      base64urlToBytes(sigB64) as BufferSource,
      textEncoder.encode(`${headerB64}.${payloadB64}`),
    );
    expect(valid).toBe(true);
  });
});

describe("APNs transport", () => {
  it("sends pinned HTTP/2 alert requests, caches JWT, and reports sent", async () => {
    let clock = 1_700_000_000_000;
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
    const sender = createNativeStudentPushSender(
      {
        apns: readApnsConfig({
          STUDENT_PUSH_APNS_TEAM_ID: "TEAM123456",
          STUDENT_PUSH_APNS_KEY_ID: "KEY1234567",
          STUDENT_PUSH_APNS_PRIVATE_KEY: apnsKey.pem,
          STUDENT_PUSH_APNS_ENV: "sandbox",
        }),
        fcm: null,
      },
      { fetch: fetchMock, now: () => clock },
    );

    expect(sender.configured).toBe(true);
    expect(sender.providers).toEqual(["apns"]);

    const first = await sender.send(apnsDelivery());
    expect(first).toEqual({ outcome: "sent", status: 200, retryAfter: null });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://api.sandbox.push.apple.com/3/device/${VALID_APNS_TOKEN}`);
    expect(init?.redirect).toBe("manual");
    const headers = init?.headers as Record<string, string>;
    expect(headers["apns-topic"]).toBe(STUDENT_APNS_DEFAULT_BUNDLE_ID);
    expect(headers["apns-push-type"]).toBe("alert");
    expect(headers["apns-priority"]).toBe("10");
    expect(headers["apns-collapse-id"]).toBe("11111111-1111-4111-8111-111111111111");
    const firstAuth = headers.authorization;

    // Reuses cached JWT within 45 min.
    clock += 10 * 60 * 1000;
    await sender.send(apnsDelivery());
    expect((fetchMock.mock.calls[1][1]?.headers as Record<string, string>).authorization).toBe(firstAuth);

    // Refreshes JWT after 45 min.
    clock += 40 * 60 * 1000;
    await sender.send(apnsDelivery());
    expect((fetchMock.mock.calls[2][1]?.headers as Record<string, string>).authorization).not.toBe(firstAuth);
  });

  it("handles invalid tokens, provider token expiry, retries, redirects, and malformed tokens", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const sender = createNativeStudentPushSender(
      {
        apns: readApnsConfig({
          STUDENT_PUSH_APNS_TEAM_ID: "TEAM123456",
          STUDENT_PUSH_APNS_KEY_ID: "KEY1234567",
          STUDENT_PUSH_APNS_PRIVATE_KEY: apnsKey.pem,
        }),
        fcm: null,
      },
      { fetch: fetchMock, now: () => 1_700_000_000_000 },
    );

    // Malformed non-hex token rejected without HTTP call.
    expect(await sender.send(apnsDelivery({ token: "not-a-hex-apns-token!" }))).toEqual({
      outcome: "failed",
      status: null,
      retryAfter: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();

    // 410 -> gone.
    fetchMock.mockResolvedValueOnce(jsonResponse({ reason: "Unregistered" }, 410));
    expect(await sender.send(apnsDelivery())).toEqual({ outcome: "gone", status: 410, retryAfter: null });

    // 400 BadDeviceToken -> gone.
    fetchMock.mockResolvedValueOnce(jsonResponse({ reason: "BadDeviceToken" }, 400));
    expect(await sender.send(apnsDelivery())).toEqual({ outcome: "gone", status: 400, retryAfter: null });

    // 400 DeviceTokenNotForTopic -> failed (does not delete valid device on env/bundle mismatch).
    fetchMock.mockResolvedValueOnce(jsonResponse({ reason: "DeviceTokenNotForTopic" }, 400));
    expect(await sender.send(apnsDelivery())).toEqual({ outcome: "failed", status: 400, retryAfter: null });

    // 403 ExpiredProviderToken -> retry.
    fetchMock.mockResolvedValueOnce(jsonResponse({ reason: "ExpiredProviderToken" }, 403));
    expect(await sender.send(apnsDelivery())).toEqual({ outcome: "retry", status: 403, retryAfter: null });

    // 403 InvalidProviderToken -> failed.
    fetchMock.mockResolvedValueOnce(jsonResponse({ reason: "InvalidProviderToken" }, 403));
    expect(await sender.send(apnsDelivery())).toEqual({ outcome: "failed", status: 403, retryAfter: null });

    // 429 with Retry-After -> retry.
    fetchMock.mockResolvedValueOnce(jsonResponse({ reason: "TooManyRequests" }, 429, { "retry-after": "120" }));
    expect(await sender.send(apnsDelivery())).toEqual({ outcome: "retry", status: 429, retryAfter: 120 });

    // 302 redirect -> failed (never followed).
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://evil.example" } }));
    expect(await sender.send(apnsDelivery())).toEqual({ outcome: "failed", status: 302, retryAfter: null });

    // Network error -> retry.
    fetchMock.mockRejectedValueOnce(new Error("timeout"));
    expect(await sender.send(apnsDelivery())).toEqual({ outcome: "retry", status: null, retryAfter: null });
  });
});

describe("FCM HTTP v1 transport", () => {
  it("exchanges OAuth2 token once across concurrent sends and posts pinned FCM messages", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      if (url === "https://oauth2.googleapis.com/token") {
        return jsonResponse({ access_token: "ya29.test-token", expires_in: 3600 }, 200);
      }
      return jsonResponse({ name: "projects/edra-student-prod/messages/1" }, 200);
    });

    const sender = createNativeStudentPushSender(
      {
        apns: null,
        fcm: readFcmConfig({
          STUDENT_PUSH_FCM_PROJECT_ID: "edra-student-prod",
          STUDENT_PUSH_FCM_CLIENT_EMAIL: "push@edra-student-prod.iam.gserviceaccount.com",
          STUDENT_PUSH_FCM_PRIVATE_KEY: fcmKey.pem,
        }),
      },
      { fetch: fetchMock, now: () => 1_700_000_000_000 },
    );

    expect(sender.configured).toBe(true);
    expect(sender.providers).toEqual(["fcm"]);

    const [a, b] = await Promise.all([sender.send(fcmDelivery()), sender.send(fcmDelivery())]);
    expect(a).toEqual({ outcome: "sent", status: 200, retryAfter: null });
    expect(b).toEqual({ outcome: "sent", status: 200, retryAfter: null });

    const tokenCalls = fetchMock.mock.calls.filter(([url]) => url === "https://oauth2.googleapis.com/token");
    const sendCalls = fetchMock.mock.calls.filter(([url]) =>
      url === "https://fcm.googleapis.com/v1/projects/edra-student-prod/messages:send",
    );
    expect(tokenCalls).toHaveLength(1);
    expect(sendCalls).toHaveLength(2);
    expect(tokenCalls[0][1]?.redirect).toBe("manual");
    expect(sendCalls[0][1]?.redirect).toBe("manual");
    expect((sendCalls[0][1]?.headers as Record<string, string>).authorization).toBe("Bearer ya29.test-token");
  });

  it("handles unregistered tokens, project-ID 404 safely, 401 refresh, and retryable errors", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      if (url === "https://oauth2.googleapis.com/token") {
        return jsonResponse({ access_token: "ya29.fresh", expires_in: 3600 }, 200);
      }
      return jsonResponse({ name: "ok" }, 200);
    });

    const cache = {};
    const sender = createNativeStudentPushSender(
      {
        apns: null,
        fcm: readFcmConfig({
          STUDENT_PUSH_FCM_PROJECT_ID: "edra-student-prod",
          STUDENT_PUSH_FCM_CLIENT_EMAIL: "push@edra-student-prod.iam.gserviceaccount.com",
          STUDENT_PUSH_FCM_PRIVATE_KEY: fcmKey.pem,
        }),
      },
      { fetch: fetchMock, now: () => 1_700_000_000_000, cache },
    );

    // 404 with UNREGISTERED -> gone.
    fetchMock.mockImplementationOnce(async () => jsonResponse({ access_token: "ya29.1", expires_in: 3600 }, 200));
    fetchMock.mockImplementationOnce(async () => jsonResponse({
      error: {
        status: "NOT_FOUND",
        message: "Requested entity was not found.",
        details: [{ errorCode: "UNREGISTERED" }],
      },
    }, 404));
    expect(await sender.send(fcmDelivery())).toEqual({ outcome: "gone", status: 404, retryAfter: null });

    // 404 without token error (e.g. wrong project ID) -> failed (preserves valid device rows).
    fetchMock.mockImplementationOnce(async () => jsonResponse({
      error: {
        status: "NOT_FOUND",
        message: "Project edra-typo not found.",
      },
    }, 404));
    expect(await sender.send(fcmDelivery())).toEqual({ outcome: "failed", status: 404, retryAfter: null });

    // 400 INVALID_ARGUMENT mentioning registration token -> gone.
    fetchMock.mockImplementationOnce(async () => jsonResponse({
      error: {
        status: "INVALID_ARGUMENT",
        message: "The registration token is not a valid FCM registration token",
        details: [{ errorCode: "INVALID_ARGUMENT" }],
      },
    }, 400));
    expect(await sender.send(fcmDelivery())).toEqual({ outcome: "gone", status: 400, retryAfter: null });

    // 400 INVALID_ARGUMENT unrelated -> failed.
    fetchMock.mockImplementationOnce(async () => jsonResponse({
      error: {
        status: "INVALID_ARGUMENT",
        message: "Invalid notification payload",
        details: [{ errorCode: "INVALID_ARGUMENT" }],
      },
    }, 400));
    expect(await sender.send(fcmDelivery())).toEqual({ outcome: "failed", status: 400, retryAfter: null });

    // 401 -> clears cached token and returns retry.
    fetchMock.mockImplementationOnce(async () => jsonResponse({ error: { status: "UNAUTHENTICATED" } }, 401));
    expect(await sender.send(fcmDelivery())).toEqual({ outcome: "retry", status: 401, retryAfter: null });

    // Next call fetches a new OAuth2 token; 429 returns retry with Retry-After.
    fetchMock.mockImplementationOnce(async () => jsonResponse({ access_token: "ya29.2", expires_in: 3600 }, 200));
    fetchMock.mockImplementationOnce(async () => jsonResponse({
      error: { status: "RESOURCE_EXHAUSTED", details: [{ errorCode: "QUOTA_EXCEEDED" }] },
    }, 429, { "retry-after": "60" }));
    expect(await sender.send(fcmDelivery())).toEqual({ outcome: "retry", status: 429, retryAfter: 60 });

    // OAuth token failure with 503 -> retry.
    clearNativePushTokenCache();
    const failingAuthSender = createStudentPushSenderFromEnv(
      {
        STUDENT_PUSH_FCM_PROJECT_ID: "edra-student-prod",
        STUDENT_PUSH_FCM_CLIENT_EMAIL: "push@edra-student-prod.iam.gserviceaccount.com",
        STUDENT_PUSH_FCM_PRIVATE_KEY: fcmKey.pem,
      },
      {
        fetch: vi.fn<typeof fetch>(async () => jsonResponse({ error: "temporarily_unavailable" }, 503)),
      },
    );
    expect(await failingAuthSender.send(fcmDelivery())).toEqual({ outcome: "retry", status: 503, retryAfter: null });
  });

  it("handles partial provider configuration without touching unconfigured providers", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const unconfigured = createStudentPushSenderFromEnv({}, { fetch: fetchMock });
    expect(unconfigured.configured).toBe(false);
    expect(unconfigured.providers).toEqual([]);

    const apnsOnly = createStudentPushSenderFromEnv(
      {
        STUDENT_PUSH_APNS_TEAM_ID: "TEAM123456",
        STUDENT_PUSH_APNS_KEY_ID: "KEY1234567",
        STUDENT_PUSH_APNS_PRIVATE_KEY: apnsKey.pem,
      },
      { fetch: fetchMock },
    );
    expect(apnsOnly.configured).toBe(true);
    expect(apnsOnly.providers).toEqual(["apns"]);
    expect(await apnsOnly.send(fcmDelivery())).toEqual({ outcome: "skipped", status: null, retryAfter: null });
    expect(await apnsOnly.send(apnsDelivery({ provider: "expo" }))).toEqual({
      outcome: "skipped",
      status: null,
      retryAfter: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();

    const fcmOnly = createStudentPushSenderFromEnv(
      {
        STUDENT_PUSH_FCM_PROJECT_ID: "edra-student-prod",
        STUDENT_PUSH_FCM_CLIENT_EMAIL: "push@edra-student-prod.iam.gserviceaccount.com",
        STUDENT_PUSH_FCM_PRIVATE_KEY: fcmKey.pem,
      },
      { fetch: fetchMock },
    );
    expect(fcmOnly.configured).toBe(true);
    expect(fcmOnly.providers).toEqual(["fcm"]);
    expect(await fcmOnly.send(apnsDelivery())).toEqual({ outcome: "skipped", status: null, retryAfter: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
