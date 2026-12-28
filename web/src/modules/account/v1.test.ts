import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  withStudentApi: vi.fn(),
  readStudentAccount: vi.fn(),
  saveStudentPreferencesFor: vi.fn(),
  signAvatarFor: vi.fn(),
  saveProfileFor: vi.fn(),
  uploadAvatarFor: vi.fn(),
  removeAvatarFor: vi.fn(),
  deleteAccountFor: vi.fn(),
  callAccountEdge: vi.fn(),
}));

vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/api/handler", () => ({
  withStaffApi: vi.fn(),
  withStudentApi: mocks.withStudentApi,
}));
vi.mock("./server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./server")>();
  return {
    ...actual,
    readStudentAccount: mocks.readStudentAccount,
    saveStudentPreferencesFor: mocks.saveStudentPreferencesFor,
    signAvatarFor: mocks.signAvatarFor,
  };
});
vi.mock("./operations.server", () => ({
  saveProfileFor: mocks.saveProfileFor,
  uploadAvatarFor: mocks.uploadAvatarFor,
  removeAvatarFor: mocks.removeAvatarFor,
  deleteAccountFor: mocks.deleteAccountFor,
}));
vi.mock("./edge.server", () => ({
  callAccountEdge: mocks.callAccountEdge,
}));

import {
  studentAccount,
  studentAccountAvatar,
  studentAccountContacts,
  studentAccountDeletion,
  studentAccountPassword,
  studentAccountPreferences,
} from "./v1";

const CONTEXT = {
  requestId: "req-1",
  origin: null,
  methods: "GET, PATCH, OPTIONS",
  token: "bearer-token",
  authority: { userId: "00000000-0000-4000-8000-000000000001", db: {} },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.withStudentApi.mockImplementation(async (_req, methods, _kind, handler) => handler({ ...CONTEXT, methods }));
});

describe("student account v1 API", () => {
  it("GET /account returns snake_case student snapshot", async () => {
    mocks.readStudentAccount.mockResolvedValue({
      userId: CONTEXT.authority.userId,
      fullName: "Maya Hassan",
      displayName: null,
      name: "Maya Hassan",
      avatarUrl: null,
      avatarExpiresAt: null,
      avatarVersion: null,
      loginPhone: "+201001234567",
      parentPhone: "+201007654321",
      parentVerified: true,
      levelId: "secondary-2",
      levelLabel: "Second Secondary",
      preferences: {
        timeFormat: "12h",
        autoAdvance: true,
        playbackSpeed: 1,
        pushClasses: true,
        pushAssignments: true,
        pushExams: true,
        pushAnnouncements: true,
        classReminderMinutes: 30,
        saveRecentSearches: true,
      },
    });
    const res = await studentAccount.GET(new Request("https://edra.test/api/v1/student/account"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user_id).toBe(CONTEXT.authority.userId);
    expect(body.full_name).toBe("Maya Hassan");
    expect(body.preferences.time_format).toBe("12h");
    expect(body.avatar_path).toBeUndefined();
  });

  it("PATCH /account rejects extra fields and saves valid names", async () => {
    const bad = await studentAccount.PATCH(new Request("https://edra.test/api/v1/student/account", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ full_name: "Maya", display_name: null, user_id: "other" }),
    }));
    expect(bad.status).toBe(400);
    expect(mocks.saveProfileFor).not.toHaveBeenCalled();

    mocks.saveProfileFor.mockResolvedValue({ ok: true, fullName: "Maya Hassan", displayName: "Maya" });
    const ok = await studentAccount.PATCH(new Request("https://edra.test/api/v1/student/account", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ full_name: "Maya Hassan", display_name: "Maya" }),
    }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ full_name: "Maya Hassan", display_name: "Maya", name: "Maya" });
  });

  it("POST /account/deletion validates phrase and maps owner conflict", async () => {
    mocks.deleteAccountFor.mockResolvedValueOnce({ ok: false, message: "Type “delete my account” to confirm.", reason: "invalid_confirmation" });
    const bad = await studentAccountDeletion.POST(new Request("https://edra.test/api/v1/student/account/deletion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmation: "wrong" }),
    }));
    expect(bad.status).toBe(400);

    mocks.deleteAccountFor.mockResolvedValueOnce({ ok: false, message: "Transfer first.", reason: "owner_must_transfer" });
    const conflict = await studentAccountDeletion.POST(new Request("https://edra.test/api/v1/student/account/deletion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmation: "delete my account" }),
    }));
    expect(conflict.status).toBe(409);

    mocks.deleteAccountFor.mockResolvedValueOnce({ ok: true });
    const ok = await studentAccountDeletion.POST(new Request("https://edra.test/api/v1/student/account/deletion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmation: "delete my account" }),
    }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ deleted: true });
  });

  it("POST /account/avatar rejects non-multipart and maps conflict with fresh signed avatar", async () => {
    const bad = await studentAccountAvatar.POST(new Request("https://edra.test/api/v1/student/account/avatar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }));
    expect(bad.status).toBe(422);

    mocks.uploadAvatarFor.mockResolvedValue({ ok: false, message: "Changed elsewhere", avatarPath: "u/a.webp", conflict: true });
    mocks.signAvatarFor.mockResolvedValue({ avatarUrl: "https://cdn.test/a.webp", avatarExpiresAt: "2027-01-01T00:00:00.000Z", avatarVersion: "a".repeat(32) });
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }), "crop.jpg");
    form.append("expected", "b".repeat(32));
    const conflict = await studentAccountAvatar.POST(new Request("https://edra.test/api/v1/student/account/avatar", { method: "POST", body: form }));
    expect(conflict.status).toBe(409);
    const body = await conflict.json();
    expect(body.error.details.reason).toBe("avatar_conflict");
    expect(body.error.details.current.avatar_version).toBe("a".repeat(32));
  });

  it("PATCH /account/preferences rejects empty patch and invalid values", async () => {
    const empty = await studentAccountPreferences.PATCH(new Request("https://edra.test/api/v1/student/account/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }));
    expect(empty.status).toBe(400);

    const badSpeed = await studentAccountPreferences.PATCH(new Request("https://edra.test/api/v1/student/account/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playback_speed: 3 }),
    }));
    expect(badSpeed.status).toBe(400);

    mocks.saveStudentPreferencesFor.mockResolvedValue({
      timeFormat: "12h", autoAdvance: false, playbackSpeed: 1.5,
      pushClasses: true, pushAssignments: false, pushExams: true, pushAnnouncements: true,
      classReminderMinutes: 60, saveRecentSearches: false,
    });
    const ok = await studentAccountPreferences.PATCH(new Request("https://edra.test/api/v1/student/account/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ time_format: "12h", auto_advance: false, playback_speed: 1.5 }),
    }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).preferences.playback_speed).toBe(1.5);
  });

  it("forwards contacts and password actions to account edge functions with caller token", async () => {
    mocks.callAccountEdge.mockResolvedValueOnce({ ok: true, status: 200, body: { loginPhone: "+201001234567", parentPhone: null, operations: [] } });
    const statusRes = await studentAccountContacts.GET(new Request("https://edra.test/api/v1/student/account/contacts"));
    expect(statusRes.status).toBe(200);
    expect(mocks.callAccountEdge).toHaveBeenCalledWith("account-contact", "bearer-token", { action: "status" });

    mocks.callAccountEdge.mockResolvedValueOnce({ ok: false, status: 429, error: "cooldown", retryAt: new Date(Date.now() + 30_000).toISOString(), message: null });
    const pwRes = await studentAccountPassword.POST(new Request("https://edra.test/api/v1/student/account/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "request" }),
    }));
    expect(pwRes.status).toBe(429);
    expect((await pwRes.json()).error.details.reason).toBe("cooldown");
  });
});
