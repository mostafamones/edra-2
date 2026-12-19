import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

const { clearNativePushTokenCache } = await import("./native-push.server");
const {
  dispatchStudentNotifications,
  runStudentNotificationDispatch,
  runStudentNotificationSchedule,
} = await import("./student-dispatch.server");

const VALID_APNS_TOKEN = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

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

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  clearNativePushTokenCache();
});

describe("student notification due scheduler", () => {
  it("stays idle when service database is unavailable", async () => {
    const result = await runStudentNotificationSchedule(200, undefined, null);
    expect(result).toEqual({
      idle: true,
      summary: { classReminders: 0, assignmentsDue: 0, examsOpening: 0, examsClosing: 0, total: 0 },
    });
  });

  it("invokes generate_due_student_notifications and parses summary", async () => {
    const rpc = vi.fn(async () => ({
      data: { classReminders: 2, assignmentsDue: 1, examsOpening: 1, examsClosing: 0, total: 4 },
      error: null,
    }));
    const result = await runStudentNotificationSchedule(150, "2026-12-18T10:00:00Z", { rpc });
    expect(rpc).toHaveBeenCalledWith("generate_due_student_notifications", {
      p_limit: 150,
      p_now: "2026-12-18T10:00:00Z",
    });
    expect(result).toEqual({
      idle: false,
      summary: { classReminders: 2, assignmentsDue: 1, examsOpening: 1, examsClosing: 0, total: 4 },
    });
  });

  it("fails closed to idle on RPC error", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { message: "boom" } }));
    const result = await runStudentNotificationSchedule(200, undefined, { rpc });
    expect(result.idle).toBe(true);
    expect(result.summary.total).toBe(0);
  });
});

describe("student push notification dispatch", () => {
  it("stays idle and makes no RPC or external calls when sender is unconfigured", async () => {
    const rpc = vi.fn();
    const count = await dispatchStudentNotifications(20, { configured: false, send: vi.fn() }, { rpc });
    expect(count).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("claims leased deliveries, dispatches through adapter, and reports outcomes", async () => {
    const deliveryId = "11111111-1111-4111-8111-111111111111";
    const rpc = vi.fn(async (name: string) => {
      if (name === "claim_student_notification_deliveries") {
        return {
          data: [
            {
              deliveryId,
              platform: "ios",
              provider: "apns",
              token: "apns_token_1234567890",
              category: "announcements",
              title: "Room change",
              body: "Meet in Room 3",
              academyName: "Newton Academy",
              deepLink: "edra-student://announcements/8f1d2c3b-1111-4222-8333-444455556666/9f1d2c3b-1111-4222-8333-444455556666",
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const send = vi.fn(async () => ({ outcome: "sent" as const, status: 200, retryAfter: null }));
    const count = await dispatchStudentNotifications(20, { configured: true, send }, { rpc });
    expect(count).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("complete_student_notification_delivery", {
      p_delivery_id: deliveryId,
      p_outcome: "sent",
      p_status: 200,
      p_retry_after: null,
    });
  });

  it("reports gone outcome when device token is rejected by provider", async () => {
    const deliveryId = "22222222-2222-4222-8222-222222222222";
    const rpc = vi.fn(async (name: string) => {
      if (name === "claim_student_notification_deliveries") {
        return {
          data: [
            {
              deliveryId,
              platform: "android",
              provider: "fcm",
              token: "fcm_expired_token_1234567890",
              category: "exams",
              title: "Forces exam",
              body: "Your result is ready.",
              academyName: "Newton Academy",
              deepLink: "edra-student://notifications",
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const send = vi.fn(async () => ({ outcome: "gone" as const, status: 410, retryAfter: null }));
    const count = await dispatchStudentNotifications(20, { configured: true, send }, { rpc });
    expect(count).toBe(1);
    expect(rpc).toHaveBeenCalledWith("complete_student_notification_delivery", {
      p_delivery_id: deliveryId,
      p_outcome: "gone",
      p_status: 410,
      p_retry_after: null,
    });
  });

  it("stays idle automatically when no push env credentials are configured", async () => {
    vi.stubEnv("STUDENT_PUSH_APNS_TEAM_ID", "");
    vi.stubEnv("STUDENT_PUSH_APNS_KEY_ID", "");
    vi.stubEnv("STUDENT_PUSH_APNS_PRIVATE_KEY", "");
    vi.stubEnv("STUDENT_PUSH_FCM_PROJECT_ID", "");
    vi.stubEnv("STUDENT_PUSH_FCM_CLIENT_EMAIL", "");
    vi.stubEnv("STUDENT_PUSH_FCM_PRIVATE_KEY", "");
    const rpc = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const claimed = await runStudentNotificationDispatch(2, 20, undefined, { rpc });
    expect(claimed).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("claims only APNs deliveries when only APNs credentials are configured", async () => {
    const pem = await generateTestPem("apns");
    vi.stubEnv("STUDENT_PUSH_APNS_TEAM_ID", "TEAM123456");
    vi.stubEnv("STUDENT_PUSH_APNS_KEY_ID", "KEY1234567");
    vi.stubEnv("STUDENT_PUSH_APNS_PRIVATE_KEY", pem);
    vi.stubEnv("STUDENT_PUSH_FCM_PROJECT_ID", "");
    vi.stubEnv("STUDENT_PUSH_FCM_CLIENT_EMAIL", "");
    vi.stubEnv("STUDENT_PUSH_FCM_PRIVATE_KEY", "");

    const deliveryId = "33333333-3333-4333-8333-333333333333";
    const rpc = vi.fn(async (name: string) => {
      if (name === "claim_student_notification_deliveries") {
        return {
          data: [{
            deliveryId,
            platform: "ios",
            provider: "apns",
            token: VALID_APNS_TOKEN,
            category: "announcements",
            title: "Schedule update",
            body: "Moved to 18:00.",
            academyName: "Newton Academy",
            deepLink: "edra-student://notifications",
          }],
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const claimed = await runStudentNotificationDispatch(2, 20, undefined, { rpc });
    expect(claimed).toBe(1);
    expect(rpc).toHaveBeenCalledWith("claim_student_notification_deliveries", {
      p_limit: 20,
      p_providers: ["apns"],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("complete_student_notification_delivery", {
      p_delivery_id: deliveryId,
      p_outcome: "sent",
      p_status: 200,
      p_retry_after: null,
    });
  });

  it("claims both APNs and FCM deliveries when both providers are configured", async () => {
    const [apnsPem, fcmPem] = await Promise.all([generateTestPem("apns"), generateTestPem("fcm")]);
    vi.stubEnv("STUDENT_PUSH_APNS_TEAM_ID", "TEAM123456");
    vi.stubEnv("STUDENT_PUSH_APNS_KEY_ID", "KEY1234567");
    vi.stubEnv("STUDENT_PUSH_APNS_PRIVATE_KEY", apnsPem);
    vi.stubEnv("STUDENT_PUSH_FCM_PROJECT_ID", "edra-student-prod");
    vi.stubEnv("STUDENT_PUSH_FCM_CLIENT_EMAIL", "push@edra-student-prod.iam.gserviceaccount.com");
    vi.stubEnv("STUDENT_PUSH_FCM_PRIVATE_KEY", fcmPem);

    const rpc = vi.fn(async (name: string) => {
      if (name === "claim_student_notification_deliveries") {
        return {
          data: [
            {
              deliveryId: "44444444-4444-4444-8444-444444444444",
              platform: "ios",
              provider: "apns",
              token: VALID_APNS_TOKEN,
              category: "classes",
              title: "Physics starts soon",
              body: "Starts in 30 minutes.",
              academyName: "Newton Academy",
              deepLink: "edra-student://notifications",
            },
            {
              deliveryId: "55555555-5555-4555-8555-555555555555",
              platform: "android",
              provider: "fcm",
              token: "fcm_token_example_1234567890abcdef",
              category: "exams",
              title: "Kinematics exam",
              body: "Your result is ready.",
              academyName: "Newton Academy",
              deepLink: "edra-student://notifications",
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url) === "https://oauth2.googleapis.com/token") {
        return new Response(JSON.stringify({ access_token: "ya29.ok", expires_in: 3600 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(null, { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const claimed = await runStudentNotificationDispatch(2, 20, undefined, { rpc });
    expect(claimed).toBe(2);
    expect(rpc).toHaveBeenCalledWith("claim_student_notification_deliveries", {
      p_limit: 20,
      p_providers: ["apns", "fcm"],
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
