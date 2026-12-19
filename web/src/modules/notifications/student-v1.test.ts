import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  staff: false as boolean,
}));

vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => {
    if (token !== "student.token.ok") return null;
    const db = {
      rpc: async (name: string, args?: unknown) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        if (name === "is_staff_account") return { data: mocks.staff, error: null };
        return mocks.rpc(name, args);
      },
    };
    return { userId: "00000000-0000-4000-8000-000000000101", db };
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => { throw new Error("cookie client must not be used"); },
}));

const {
  studentNotifications,
  studentNotificationsReadAll,
  studentNotificationRead,
  studentAnnouncementDetail,
  studentAnnouncementReaction,
  studentPushDevices,
} = await import("./student-v1");

const ACADEMY_ID = "8f1d2c3b-1111-4222-8333-444455556666";
const ANN_ID = "9f1d2c3b-1111-4222-8333-444455556666";
const NOTIF_ID = "af1d2c3b-1111-4222-8333-444455556666";
const AUTH = { authorization: "Bearer student.token.ok" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff = false;
});

describe("student notifications & announcements v1 API", () => {
  it("lists unified inbox including notes filter and rejects unknown filters", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: {
        unread: 2,
        hasMore: false,
        items: [
          {
            id: ANN_ID,
            kind: "announcement",
            category: "announcements",
            academyId: ACADEMY_ID,
            academyName: "Newton Academy",
            title: "Room change",
            preview: "Meet in Room 3",
            authorName: "Omar Ali",
            createdAt: "2026-12-15T09:24:00Z",
            editedAt: null,
            read: false,
            target: null,
          },
          {
            id: NOTIF_ID,
            kind: "academic_note",
            category: "notes",
            academyId: ACADEMY_ID,
            academyName: "Newton Academy",
            title: "Academic note",
            preview: "Reviewed essay outline.",
            authorName: "Ms. Salma",
            createdAt: "2026-12-15T09:10:00Z",
            editedAt: null,
            read: false,
            target: null,
          },
        ],
      },
      error: null,
    });

    const ok = await studentNotifications.GET(new Request("https://edra.test/api/v1/student/notifications?filter=notes", { headers: AUTH }));
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.unread).toBe(2);
    expect(body.items).toHaveLength(2);
    expect(body.items.map((item: { kind: string }) => item.kind)).toEqual(["announcement", "academic_note"]);

    const bad = await studentNotifications.GET(new Request("https://edra.test/api/v1/student/notifications?filter=invalid", { headers: AUTH }));
    expect(bad.status).toBe(400);
  });

  it("rejects staff tokens on student notifications endpoints", async () => {
    mocks.staff = true;
    const res = await studentNotifications.GET(new Request("https://edra.test/api/v1/student/notifications", { headers: AUTH }));
    expect(res.status).toBe(403);
  });

  it("marks all read and returns authoritative remaining unread count", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: { markedAnnouncements: 2, markedNotifications: 1, markedAcademicNotes: 1, unread: 0 },
      error: null,
    });
    const res = await studentNotificationsReadAll.POST(new Request("https://edra.test/api/v1/student/notifications/read-all", {
      method: "POST",
      headers: { ...AUTH, "content-type": "application/json" },
      body: JSON.stringify({ academy_id: ACADEMY_ID }),
    }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ marked_announcements: 2, marked_notifications: 1, marked_academic_notes: 1, unread: 0 });
  });

  it("marks one student notification read", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: true, error: null });
    const res = await studentNotificationRead.POST(
      new Request(`https://edra.test/api/v1/student/notifications/${NOTIF_ID}/read`, {
        method: "POST",
        headers: { ...AUTH, "content-type": "application/json" },
        body: JSON.stringify({ academy_id: ACADEMY_ID }),
      }),
      { notificationId: NOTIF_ID },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ read: true });
  });

  it("opens announcement detail with aggregate reactions only and handles withdrawal", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: {
        kind: "announcement",
        id: ANN_ID,
        academyId: ACADEMY_ID,
        state: "published",
        title: "Room change",
        body: "Meet in Room 3.",
        publishedAt: "2026-12-15T09:24:00Z",
        editedAt: null,
        academy: { name: "Newton Academy", slug: "newton", icon: "atom", bannerArtwork: "physics/orbit", bannerColor: "#14532d" },
        context: { level: "Physics", group: "Group B" },
        author: { name: "Omar Ali" },
        linkedClass: null,
        read: true,
        reactions: [{ emoji: "👍", count: 4 }],
        myReaction: "👍",
      },
      error: null,
    });
    const res = await studentAnnouncementDetail.GET(
      new Request(`https://edra.test/api/v1/student/announcements/${ANN_ID}?academy_id=${ACADEMY_ID}`, { headers: AUTH }),
      { announcementId: ANN_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.kind).toBe("announcement");
    expect(body.reactions).toEqual([{ emoji: "👍", count: 4 }]);
    expect(body.my_reaction).toBe("👍");
    expect(body.author).toEqual({ name: "Omar Ali" });
    expect("reactors" in body).toBe(false);

    mocks.rpc.mockResolvedValueOnce({ data: { state: "withdrawn" }, error: null });
    const wd = await studentAnnouncementDetail.GET(
      new Request(`https://edra.test/api/v1/student/announcements/${ANN_ID}?academy_id=${ACADEMY_ID}`, { headers: AUTH }),
      { announcementId: ANN_ID },
    );
    expect(wd.status).toBe(200);
    expect(await wd.json()).toMatchObject({ state: "withdrawn" });
  });

  it("enforces the 6 curated student reactions and supports PUT set and DELETE remove", async () => {
    // Rejects non-curated emoji (e.g., 😂 from web set or arbitrary text).
    const rejected = await studentAnnouncementReaction.PUT(
      new Request(`https://edra.test/api/v1/student/announcements/${ANN_ID}/reaction`, {
        method: "PUT",
        headers: { ...AUTH, "content-type": "application/json" },
        body: JSON.stringify({ academy_id: ACADEMY_ID, emoji: "😂" }),
      }),
      { announcementId: ANN_ID },
    );
    expect(rejected.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();

    // Accepts curated emoji 🔥.
    mocks.rpc.mockResolvedValueOnce({
      data: { reactions: [{ emoji: "🔥", count: 1 }], myReaction: "🔥" },
      error: null,
    });
    const put = await studentAnnouncementReaction.PUT(
      new Request(`https://edra.test/api/v1/student/announcements/${ANN_ID}/reaction`, {
        method: "PUT",
        headers: { ...AUTH, "content-type": "application/json" },
        body: JSON.stringify({ academy_id: ACADEMY_ID, emoji: "🔥" }),
      }),
      { announcementId: ANN_ID },
    );
    expect(put.status).toBe(200);
    expect(await put.json()).toEqual({ reactions: [{ emoji: "🔥", count: 1 }], my_reaction: "🔥" });

    // DELETE removes reaction.
    mocks.rpc.mockResolvedValueOnce({
      data: { reactions: [], myReaction: null },
      error: null,
    });
    const del = await studentAnnouncementReaction.DELETE(
      new Request(`https://edra.test/api/v1/student/announcements/${ANN_ID}/reaction?academy_id=${ACADEMY_ID}`, {
        method: "DELETE",
        headers: AUTH,
      }),
      { announcementId: ANN_ID },
    );
    expect(del.status).toBe(200);
    expect(await del.json()).toEqual({ reactions: [], my_reaction: null });
  });

  it("registers and unregisters push devices", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: { id: NOTIF_ID, platform: "ios", provider: "apns", registeredAt: "2026-12-15T10:00:00Z" },
      error: null,
    });
    const post = await studentPushDevices.POST(new Request("https://edra.test/api/v1/student/push-devices", {
      method: "POST",
      headers: { ...AUTH, "content-type": "application/json" },
      body: JSON.stringify({
        platform: "ios",
        provider: "apns",
        token: "apns_device_token_1234567890",
        device_id: "install-device-001",
      }),
    }));
    expect(post.status).toBe(201);

    mocks.rpc.mockResolvedValueOnce({ data: true, error: null });
    const del = await studentPushDevices.DELETE(
      new Request("https://edra.test/api/v1/student/push-devices?device_id=install-device-001", {
        method: "DELETE",
        headers: AUTH,
      }),
    );
    expect(del.status).toBe(200);
    expect(await del.json()).toEqual({ removed: true });
  });

  it("rejects mismatched platform and provider pairs on push device registration", async () => {
    const iosWithFcm = await studentPushDevices.POST(new Request("https://edra.test/api/v1/student/push-devices", {
      method: "POST",
      headers: { ...AUTH, "content-type": "application/json" },
      body: JSON.stringify({
        platform: "ios",
        provider: "fcm",
        token: "fcm_device_token_1234567890",
        device_id: "install-device-002",
      }),
    }));
    expect(iosWithFcm.status).toBe(400);

    const androidWithApns = await studentPushDevices.POST(new Request("https://edra.test/api/v1/student/push-devices", {
      method: "POST",
      headers: { ...AUTH, "content-type": "application/json" },
      body: JSON.stringify({
        platform: "android",
        provider: "apns",
        token: "apns_device_token_1234567890",
        device_id: "install-device-003",
      }),
    }));
    expect(androidWithApns.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
