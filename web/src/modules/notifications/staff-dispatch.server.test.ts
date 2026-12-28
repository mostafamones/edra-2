import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

const { clearNativePushTokenCache, buildStaffApnsPayload, buildStaffFcmPayload } = await import("./native-push.server");
const { dispatchStaffNotifications, runStaffNotificationDispatch, staffPushMessage } = await import("./staff-dispatch.server");

const VALID_APNS_TOKEN = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const ACADEMY = "8f1d2c3b-1111-4222-8333-444455556666";
const CONCERN = "9f1d2c3b-1111-4222-8333-444455556666";
const NOTIFICATION = "af1d2c3b-1111-4222-8333-444455556666";
const MESSAGE = "bf1d2c3b-1111-4222-8333-444455556666";
const DELIVERY = "11111111-1111-4111-8111-111111111111";

async function generateTestPem(kind: "apns" | "fcm") {
  const pair = (kind === "apns"
    ? await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
    : await crypto.subtle.generateKey(
        { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
        true,
        ["sign", "verify"],
      )) as CryptoKeyPair;
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  let binary = "";
  for (const byte of der) binary += String.fromCharCode(byte);
  const b64 = btoa(binary).match(/.{1,64}/g)?.join("\n") ?? "";
  return `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`;
}

function notification(overrides: Record<string, unknown> = {}) {
  return {
    id: NOTIFICATION, kind: "concern_message", academyId: ACADEMY, concernId: CONCERN, concernTitle: "Late fees", direct: false,
    messageId: MESSAGE, actorName: "Sara Ali", createdAt: "2026-12-23T10:00:00Z", readAt: null,
    body: "Please check the invoice", media: null, deleted: false, ...overrides,
  };
}

function claimed(overrides: Record<string, unknown> = {}, item: Record<string, unknown> = {}) {
  return { deliveryId: DELIVERY, platform: "ios", provider: "apns", token: VALID_APNS_TOKEN, notification: notification(item), ...overrides };
}

const STAFF_ENV_EMPTY = {
  STUDENT_PUSH_APNS_TEAM_ID: "", STUDENT_PUSH_APNS_KEY_ID: "", STUDENT_PUSH_APNS_PRIVATE_KEY: "",
  STUDENT_PUSH_FCM_PROJECT_ID: "", STUDENT_PUSH_FCM_CLIENT_EMAIL: "", STUDENT_PUSH_FCM_PRIVATE_KEY: "",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  clearNativePushTokenCache();
});

describe("staff push message", () => {
  it("uses the browser push title and line and carries the concern and academy", () => {
    const message = staffPushMessage(claimed() as never);
    expect(message).toMatchObject({ title: "Late fees", body: "Sara Ali: Please check the invoice", academyId: ACADEMY, concernId: CONCERN, messageId: MESSAGE });

    const apns = buildStaffApnsPayload(message);
    expect(apns.aps.alert).toEqual({ title: "Late fees", body: "Sara Ali: Please check the invoice" });
    expect(apns).toMatchObject({ type: "concern", kind: "concern_message", academyId: ACADEMY, concernId: CONCERN, notificationId: NOTIFICATION, messageId: MESSAGE });

    const fcm = buildStaffFcmPayload({ ...message, platform: "android", provider: "fcm", token: "fcm-token-1234567890" });
    expect(fcm.message.android.notification.channel_id).toBe("edra-staff-default");
    expect(fcm.message.data).toEqual({ type: "concern", kind: "concern_message", academyId: ACADEMY, concernId: CONCERN, notificationId: NOTIFICATION, messageId: MESSAGE });
  });

  it("describes mentions, additions, media and deleted messages without old content", () => {
    expect(staffPushMessage(claimed({}, { kind: "concern_mention" }) as never).body).toBe("Sara Ali mentioned you: Please check the invoice");
    const added = staffPushMessage(claimed({}, { kind: "concern_added", messageId: null, body: null }) as never);
    expect(added.body).toBe("Sara Ali added you");
    expect(buildStaffFcmPayload({ ...added, platform: "android", provider: "fcm" }).message.data).not.toHaveProperty("messageId");
    expect(staffPushMessage(claimed({}, { body: null, media: { count: 1, voice: true } }) as never).body).toMatch(/^Sara Ali: .+/);
    expect(staffPushMessage(claimed({}, { body: null, deleted: true }) as never).body).toBe("Sara Ali: Message deleted");
  });
});

describe("staff native push dispatch", () => {
  it("stays idle with no RPC or network when unconfigured (fail closed)", async () => {
    for (const [key, value] of Object.entries(STAFF_ENV_EMPTY)) vi.stubEnv(key, value);
    const rpc = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await runStaffNotificationDispatch(2, 20, undefined, { rpc })).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("claims, sends and reports outcomes", async () => {
    const rpc = vi.fn(async (name: string) => name === "claim_staff_notification_deliveries"
      ? { data: [claimed()], error: null }
      : { data: null, error: null });
    const send = vi.fn(async () => ({ outcome: "sent" as const, status: 200, retryAfter: null }));
    expect(await dispatchStaffNotifications(20, { configured: true, providers: ["apns"], send }, { rpc })).toBe(1);
    expect(rpc).toHaveBeenCalledWith("claim_staff_notification_deliveries", { p_limit: 20, p_providers: ["apns"] });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ deliveryId: DELIVERY, title: "Late fees" }));
    expect(rpc).toHaveBeenCalledWith("complete_staff_notification_delivery", { p_delivery_id: DELIVERY, p_outcome: "sent", p_status: 200, p_retry_after: null });
  });

  it("reports a thrown send as failed and ignores malformed claims", async () => {
    const rpc = vi.fn(async (name: string) => name === "claim_staff_notification_deliveries"
      ? { data: [claimed()], error: null }
      : { data: null, error: null });
    const send = vi.fn(async () => { throw new Error("boom"); });
    await dispatchStaffNotifications(20, { configured: true, send }, { rpc });
    expect(rpc).toHaveBeenCalledWith("complete_staff_notification_delivery", { p_delivery_id: DELIVERY, p_outcome: "failed", p_status: null, p_retry_after: null });

    const bad = vi.fn(async () => ({ data: [{ deliveryId: "nope" }], error: null }));
    expect(await dispatchStaffNotifications(20, { configured: true, send }, { rpc: bad })).toBe(0);
  });

  it("sends to APNs with the staff topic and per-concern collapse id", async () => {
    const pem = await generateTestPem("apns");
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 200 }));
    for (const [key, value] of Object.entries(STAFF_ENV_EMPTY)) vi.stubEnv(key, value);
    vi.stubEnv("STUDENT_PUSH_APNS_TEAM_ID", "TEAM123456");
    vi.stubEnv("STUDENT_PUSH_APNS_KEY_ID", "KEY1234567");
    vi.stubEnv("STUDENT_PUSH_APNS_PRIVATE_KEY", pem);
    vi.stubEnv("STAFF_PUSH_APNS_ENV", "sandbox");
    vi.stubGlobal("fetch", fetchMock);
    const rpc = vi.fn(async (name: string) => name === "claim_staff_notification_deliveries"
      ? { data: [claimed()], error: null }
      : { data: null, error: null });
    expect(await runStaffNotificationDispatch(1, 20, undefined, { rpc })).toBe(1);
    expect(rpc).toHaveBeenCalledWith("claim_staff_notification_deliveries", { p_limit: 20, p_providers: ["apns"] });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://api.sandbox.push.apple.com/3/device/${VALID_APNS_TOKEN}`);
    const headers = init?.headers as Record<string, string>;
    expect(headers["apns-topic"]).toBe("com.mostafamones.edra");
    expect(headers["apns-collapse-id"]).toBe(`concern:${CONCERN}`);
    expect(JSON.parse(String(init?.body))).toMatchObject({ concernId: CONCERN, academyId: ACADEMY });
    expect(rpc).toHaveBeenCalledWith("complete_staff_notification_delivery", expect.objectContaining({ p_outcome: "sent" }));
  });

  it("an invalid staff APNs environment disables APNs (fail closed)", async () => {
    const pem = await generateTestPem("apns");
    for (const [key, value] of Object.entries(STAFF_ENV_EMPTY)) vi.stubEnv(key, value);
    vi.stubEnv("STUDENT_PUSH_APNS_TEAM_ID", "TEAM123456");
    vi.stubEnv("STUDENT_PUSH_APNS_KEY_ID", "KEY1234567");
    vi.stubEnv("STUDENT_PUSH_APNS_PRIVATE_KEY", pem);
    vi.stubEnv("STAFF_PUSH_APNS_ENV", "staging");
    const rpc = vi.fn();
    expect(await runStaffNotificationDispatch(1, 20, undefined, { rpc })).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });
});
