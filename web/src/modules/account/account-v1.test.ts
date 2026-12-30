import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  withStaffApi: vi.fn(),
  withStudentApi: vi.fn(),
  readAccount: vi.fn(),
  saveAccountPreferencesFor: vi.fn(),
  signAvatarFor: vi.fn(),
  saveProfileFor: vi.fn(),
  uploadAvatarFor: vi.fn(),
  removeAvatarFor: vi.fn(),
  deleteAccountFor: vi.fn(),
  callAccountEdge: vi.fn(),
}));

vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/api/handler", () => ({
  withStaffApi: mocks.withStaffApi,
  withStudentApi: mocks.withStudentApi,
}));
vi.mock("./server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./server")>();
  return {
    ...actual,
    readAccount: mocks.readAccount,
    saveAccountPreferencesFor: mocks.saveAccountPreferencesFor,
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

import { account, accountAvatar, accountContacts, accountDeletion, accountPreferences } from "./v1";

const CONTEXT = {
  requestId: "req-1",
  origin: null,
  methods: "GET, PATCH, OPTIONS",
  token: "bearer-token",
  authority: { userId: "00000000-0000-4000-8000-000000000001", db: {} },
};

const json = (method: string, body: unknown) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.withStaffApi.mockImplementation(async (_req, methods, _kind, handler) => handler({ ...CONTEXT, methods }));
  mocks.withStudentApi.mockImplementation(async () => new Response(null, { status: 599 }));
});

describe("staff account v1 API", () => {
  it("uses the any-account bearer wrapper, never the student one", async () => {
    mocks.readAccount.mockResolvedValue({
      userId: CONTEXT.authority.userId, fullName: "Omar Adel", displayName: null, name: "Omar Adel",
      avatarUrl: null, avatarExpiresAt: null, avatarVersion: null, loginPhone: "+201001234567",
      preferences: { timeFormat: "24h", pushMessages: true, pushMentions: true, pushAdded: false },
    });
    const res = await account.GET(new Request("https://edra.test/api/v1/account"));
    expect(mocks.withStaffApi).toHaveBeenCalledWith(expect.any(Request), "GET, PATCH, OPTIONS", "read", expect.any(Function));
    expect(mocks.withStudentApi).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      user_id: CONTEXT.authority.userId,
      full_name: "Omar Adel",
      display_name: null,
      name: "Omar Adel",
      avatar_url: null,
      avatar_expires_at: null,
      avatar_version: null,
      login_phone: "+201001234567",
      preferences: { time_format: "24h", push_messages: true, push_mentions: true, push_added: false },
    });
  });

  it("maps an ended session read to 401", async () => {
    mocks.readAccount.mockRejectedValue({ code: "EDRA_SESSION_INACTIVE" });
    const res = await account.GET(new Request("https://edra.test/api/v1/account"));
    expect(res.status).toBe(401);
  });

  it("PATCH saves names with student field errors and rejects extra fields", async () => {
    const bad = await account.PATCH(new Request("https://edra.test/api/v1/account", json("PATCH", { full_name: "A", display_name: null, user_id: "x" })));
    expect(bad.status).toBe(400);
    expect(mocks.saveProfileFor).not.toHaveBeenCalled();

    mocks.saveProfileFor.mockResolvedValueOnce({ ok: false, message: "Check the highlighted fields.", fieldErrors: { fullName: "Enter your full name." } });
    const invalid = await account.PATCH(new Request("https://edra.test/api/v1/account", json("PATCH", { full_name: " ", display_name: null })));
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error.details.field_errors).toEqual({ full_name: "Enter your full name." });

    mocks.saveProfileFor.mockResolvedValueOnce({ ok: true, fullName: "Omar Adel", displayName: "Omar" });
    const ok = await account.PATCH(new Request("https://edra.test/api/v1/account", json("PATCH", { full_name: "Omar Adel", display_name: "Omar" })));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ full_name: "Omar Adel", display_name: "Omar", name: "Omar" });
  });

  it("PATCH /preferences accepts only the staff subset and returns the full shape", async () => {
    const empty = await accountPreferences.PATCH(new Request("https://edra.test/api/v1/account/preferences", json("PATCH", {})));
    expect(empty.status).toBe(400);
    const studentOnly = await accountPreferences.PATCH(new Request("https://edra.test/api/v1/account/preferences", json("PATCH", { push_classes: false })));
    expect(studentOnly.status).toBe(400);
    const badFormat = await accountPreferences.PATCH(new Request("https://edra.test/api/v1/account/preferences", json("PATCH", { time_format: "am" })));
    expect(badFormat.status).toBe(400);
    expect(mocks.saveAccountPreferencesFor).not.toHaveBeenCalled();

    mocks.saveAccountPreferencesFor.mockResolvedValue({ timeFormat: "12h", pushMessages: false, pushMentions: true, pushAdded: true });
    const ok = await accountPreferences.PATCH(new Request("https://edra.test/api/v1/account/preferences", json("PATCH", { push_messages: false })));
    expect(ok.status).toBe(200);
    expect(mocks.saveAccountPreferencesFor).toHaveBeenCalledWith(CONTEXT.authority, {
      timeFormat: undefined, pushMessages: false, pushMentions: undefined, pushAdded: undefined,
    });
    expect(await ok.json()).toEqual({ preferences: { time_format: "12h", push_messages: false, push_mentions: true, push_added: true } });
  });

  it("avatar endpoints behave like the student ones", async () => {
    const notMultipart = await accountAvatar.POST(new Request("https://edra.test/api/v1/account/avatar", json("POST", {})));
    expect(notMultipart.status).toBe(422);

    mocks.uploadAvatarFor.mockResolvedValue({ ok: true, avatarPath: "u/new.webp" });
    mocks.signAvatarFor.mockResolvedValue({ avatarUrl: "https://cdn.test/new.webp", avatarExpiresAt: "2027-01-01T00:00:00.000Z", avatarVersion: "c".repeat(32) });
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }), "crop.jpg");
    const ok = await accountAvatar.POST(new Request("https://edra.test/api/v1/account/avatar", { method: "POST", body: form }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ avatar_url: "https://cdn.test/new.webp", avatar_expires_at: "2027-01-01T00:00:00.000Z", avatar_version: "c".repeat(32) });
    expect(mocks.uploadAvatarFor).toHaveBeenCalledWith(CONTEXT.authority, expect.any(Uint8Array), null, { matchByVersion: true });

    const badExpected = await accountAvatar.DELETE(new Request("https://edra.test/api/v1/account/avatar?expected=nope", { method: "DELETE" }));
    expect(badExpected.status).toBe(400);
    mocks.removeAvatarFor.mockResolvedValue({ ok: true, avatarPath: null });
    const removed = await accountAvatar.DELETE(new Request(`https://edra.test/api/v1/account/avatar?expected=${"c".repeat(32)}`, { method: "DELETE" }));
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ avatar_url: null, avatar_expires_at: null, avatar_version: null });
  });

  it("contacts accept only login phone changes and forward the caller token", async () => {
    const parent = await accountContacts.POST(new Request("https://edra.test/api/v1/account/contacts",
      json("POST", { action: "start", purpose: "parent_phone", phone: "+201001112223" })));
    expect(parent.status).toBe(400);
    expect(mocks.callAccountEdge).not.toHaveBeenCalled();

    mocks.callAccountEdge.mockResolvedValueOnce({ ok: true, status: 200, body: { operationId: "op", stage: "old" } });
    const start = await accountContacts.POST(new Request("https://edra.test/api/v1/account/contacts",
      json("POST", { action: "start", purpose: "login_phone", phone: "+201001112223" })));
    expect(start.status).toBe(200);
    expect(mocks.callAccountEdge).toHaveBeenCalledWith("account-contact", "bearer-token", { action: "start", purpose: "login_phone", phone: "+201001112223" });
    expect(await start.json()).toEqual({ operation_id: "op", stage: "old" });

    mocks.callAccountEdge.mockResolvedValueOnce({ ok: true, status: 200, body: { loginPhone: "+201001234567", parentPhone: null, operations: [] } });
    const status = await accountContacts.GET(new Request("https://edra.test/api/v1/account/contacts"));
    expect(status.status).toBe(200);
    expect(mocks.callAccountEdge).toHaveBeenLastCalledWith("account-contact", "bearer-token", { action: "status" });
  });
  it("POST /deletion confirms the phrase, refuses owners and anonymizes through the staff wrapper", async () => {
    const url = "https://edra.test/api/v1/account/deletion";
    expect((await accountDeletion.POST(new Request(url, json("POST", { confirmation: "x", extra: 1 })))).status).toBe(400);
    expect(mocks.deleteAccountFor).not.toHaveBeenCalled();

    mocks.deleteAccountFor.mockResolvedValueOnce({ ok: false, message: "Type “delete my account” to confirm.", reason: "invalid_confirmation" });
    expect((await accountDeletion.POST(new Request(url, json("POST", { confirmation: "wrong" })))).status).toBe(400);

    mocks.deleteAccountFor.mockResolvedValueOnce({ ok: false, message: "Transfer first.", reason: "owner_must_transfer" });
    const conflict = await accountDeletion.POST(new Request(url, json("POST", { confirmation: "delete my account" })));
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).error.details).toEqual({ reason: "owner_must_transfer" });

    mocks.deleteAccountFor.mockResolvedValueOnce({ ok: true });
    const ok = await accountDeletion.POST(new Request(url, json("POST", { confirmation: "delete my account" })));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ deleted: true });
    expect(mocks.deleteAccountFor).toHaveBeenLastCalledWith(CONTEXT.authority, "delete my account", { signOutLocal: false });
    expect(mocks.withStaffApi).toHaveBeenCalledWith(expect.any(Request), "POST, OPTIONS", "write", expect.any(Function));
    expect(mocks.withStudentApi).not.toHaveBeenCalled();
  });
});
