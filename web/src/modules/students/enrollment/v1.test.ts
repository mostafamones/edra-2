import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/routing", () => ({ platformOrigin: () => "http://learn.edra.localhost:3000" }));
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  preview: vi.fn(),
  staff: false as boolean,
}));
vi.mock("./preview.server", () => ({ previewStudentEntry: mocks.preview }));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => token === "aaa.bbb.ccc" ? {
    userId: "user-1",
    db: {
      rpc: async (name: string, args?: unknown) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        if (name === "is_staff_account") return { data: mocks.staff, error: null };
        return mocks.rpc(name, args);
      },
    },
  } : null,
}));

const v1 = await import("./v1");

const TOKEN = "A".repeat(42) + "-";
const LINK = `http://learn.edra.localhost:3000/invite/student/${TOKEN}`;
const TRACK = "6f1d2c3b-1111-4222-8333-444455556666";
const GROUP = "7f1d2c3b-1111-4222-8333-444455556666";
const CONFIRMATION = "c".repeat(64);
const ACADEMY = { id: "8f1d2c3b-1111-4222-8333-444455556666", name: "Nile", slug: "nile", icon: "atom" };
const auth = { authorization: "Bearer aaa.bbb.ccc" };
const post = (body: unknown, headers: Record<string, string> = auth) => new Request("http://learn.edra.localhost:3000/api/v1/student/invitations/x", {
  method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
});
const states: Record<string, unknown> = {
  existing: { result: "existing", academy: ACADEMY, student: { fullName: "Mona Adel", levelName: "First Secondary", trackName: null, groupName: "A", studentCode: "S-104" }, confirmation: CONFIRMATION },
  enroll: { result: "enroll", academy: ACADEMY, returning: true, programs: [{ levelId: "secondary-1", levelName: "First Secondary", trackId: null, trackName: null, groups: [] }], confirmation: CONFIRMATION },
  changed: { result: "changed", academy: ACADEMY },
  connected: { result: "connected", academy: ACADEMY },
  staff_help: { result: "staff_help", academy: ACADEMY, reason: "conflict" },
  group_full: { result: "group_full", academy: ACADEMY },
};
const answers = (preview: string, complete?: string) => mocks.rpc.mockImplementation(async (name: string) => ({
  data: name.startsWith("preview") ? states[preview] : states[complete ?? "connected"], error: null,
}));
const called = () => mocks.rpc.mock.calls.map(([name, args]) => [name, args]);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff = false;
});

describe("POST /api/v1/student/invitations/preview", () => {
  it("returns only display identity and year to a signed-out caller", async () => {
    mocks.preview.mockResolvedValue({ result: "valid", kind: "invite", academy: { name: "Nile", icon: "atom", bannerArtwork: "waves", bannerColor: null }, year: { startYear: 2026 } });
    const response = await v1.invitationPreview.POST(post({ link: LINK }, {}));
    expect(await response.json()).toEqual({ kind: "invite", academy: { name: "Nile", icon: "atom", banner_artwork: "waves", banner_color: null }, year: { start_year: 2026 } });
    expect(mocks.preview).toHaveBeenCalledWith({ kind: "invite", token: TOKEN });
  });

  it("rejects credentials, foreign links and unknown tokens", async () => {
    expect((await (await v1.invitationPreview.POST(post({ link: LINK }))).json()).error.code).toBe("UNEXPECTED_CREDENTIALS");
    expect((await (await v1.invitationPreview.POST(post({ link: `https://evil.example/invite/student/${TOKEN}` }, {}))).json()).error.code).toBe("INVITATION_INVALID");
    expect(mocks.preview).not.toHaveBeenCalled();
    mocks.preview.mockResolvedValue({ result: "invalid" });
    const unknown = await v1.invitationPreview.POST(post({ kind: "booking", token: TOKEN }, {}));
    expect([unknown.status, (await unknown.json()).error.code]).toEqual([404, "INVITATION_INVALID"]);
  });
});

describe("POST /api/v1/student/invitations/resolution", () => {
  it("resolves as the caller through the kind-specific wrapper and never links", async () => {
    answers("existing");
    const response = await v1.invitationResolution.POST(post({ kind: "booking", token: TOKEN }));
    expect(await response.json()).toEqual({
      result: "existing", academy: ACADEMY, confirmation: CONFIRMATION,
      student: { full_name: "Mona Adel", level_name: "First Secondary", track_name: null, group_name: "A", student_code: "S-104" },
    });
    expect(called()).toEqual([["preview_student_booking_entry", { p_token: TOKEN }]]);
  });

  it("drops the booking form prefill and refuses staff accounts", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "form", academy: ACADEMY, prefill: { fullName: "x", studentPhone: "+201012345678", parentPhone: null, levelId: "secondary-1" } }, error: null });
    expect(await (await v1.invitationResolution.POST(post({ link: LINK }))).json()).toEqual({ result: "form", academy: ACADEMY });
    mocks.staff = true;
    expect((await (await v1.invitationResolution.POST(post({ link: LINK }))).json()).error.code).toBe("STUDENT_ACCOUNT_REQUIRED");
  });

  it("answers invalid for an unparseable link without a database call", async () => {
    expect(await (await v1.invitationResolution.POST(post({ link: "not a link" }))).json()).toEqual({ result: "invalid" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/student/invitations/completion", () => {
  it("connects through the reviewed wrapper with the opaque confirmation and no client choices", async () => {
    answers("existing");
    const response = await v1.invitationCompletion.POST(post({ link: LINK, intent: "connect", confirmation: CONFIRMATION }));
    expect(await response.json()).toEqual({ result: "connected", academy: ACADEMY });
    expect(called()).toEqual([["confirm_student_invite", { p_token: TOKEN, p_intent: "connect", p_confirmation: CONFIRMATION, p_track_id: null, p_group_id: null }]]);
  });

  it("enrolls with the chosen track and group and returns a full group for re-choice", async () => {
    answers("enroll", "group_full");
    const response = await v1.invitationCompletion.POST(post({ kind: "booking", token: TOKEN, intent: "enroll", confirmation: CONFIRMATION, track_id: TRACK, group_id: GROUP }));
    expect(await response.json()).toEqual({ result: "group_full", academy: ACADEMY });
    expect(called()).toEqual([["confirm_student_booking_entry", { p_token: TOKEN, p_intent: "enroll", p_confirmation: CONFIRMATION, p_track_id: TRACK, p_group_id: GROUP }]]);
  });

  it("answers 409 with the fresh resolution when the database reports the reviewed state changed", async () => {
    answers("enroll", "changed");
    const response = await v1.invitationCompletion.POST(post({ link: LINK, intent: "connect", confirmation: CONFIRMATION }));
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error.code).toBe("ENTRY_CHANGED");
    expect(body.error.details.state).toMatchObject({ result: "enroll", confirmation: CONFIRMATION });
    expect(called().map(([name]) => name)).toEqual(["confirm_student_invite", "preview_student_invite"]);
  });

  it("answers connected on retry after success", async () => {
    answers("connected", "connected");
    expect(await (await v1.invitationCompletion.POST(post({ link: LINK, intent: "enroll", confirmation: CONFIRMATION, track_id: null, group_id: null }))).json()).toEqual({ result: "connected", academy: ACADEMY });
    expect(called()).toHaveLength(1);
  });

  it("rejects a missing or malformed confirmation, client identifiers and ambiguous references", async () => {
    for (const body of [
      { link: LINK, intent: "connect" },
      { link: LINK, intent: "connect", confirmation: "not-a-fingerprint" },
      { link: LINK, intent: "connect", confirmation: CONFIRMATION, record_id: TRACK },
      { link: LINK, intent: "connect", confirmation: CONFIRMATION, student_id: TRACK },
      { link: LINK, intent: "enroll", confirmation: CONFIRMATION, track_id: null, group_id: null, level_id: "secondary-3" },
      { link: LINK, intent: "connect", confirmation: CONFIRMATION, track_id: TRACK },
      { link: LINK, kind: "invite", token: TOKEN, intent: "connect", confirmation: CONFIRMATION },
      { link: LINK, intent: "enroll", confirmation: CONFIRMATION },
      { link: LINK },
    ]) {
      expect((await v1.invitationCompletion.POST(post(body))).status).toBe(400);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("requires a bearer and rejects mixed credentials", async () => {
    expect((await v1.invitationCompletion.POST(post({ link: LINK, intent: "connect", confirmation: CONFIRMATION }, {}))).status).toBe(401);
    const mixed = await v1.invitationCompletion.POST(post({ link: LINK, intent: "connect", confirmation: CONFIRMATION }, { ...auth, cookie: "edra-auth-v1=x" }));
    expect((await mixed.json()).error.code).toBe("AMBIGUOUS_AUTHENTICATION");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("student academies", () => {
  const link = { id: ACADEMY.id, name: "Nile", slug: "nile", access: "not_started", participationType: "online_only" };
  const get = () => new Request("http://learn.edra.localhost:3000/api/v1/student/academies", { headers: auth });

  it("lists connected academies for the handoff", async () => {
    mocks.rpc.mockResolvedValue({ data: [link], error: null });
    expect(await (await v1.academies.GET(get())).json()).toEqual({ academies: [{ id: ACADEMY.id, name: "Nile", slug: "nile", access: "not_started", participation_type: "online_only" }] });
  });

  it("returns one connected academy and 404 for any other id", async () => {
    mocks.rpc.mockImplementation(async (name: string) => name === "list_my_student_academies"
      ? { data: [link], error: null }
      : { data: { academy: ACADEMY, startYear: 2026, access: "not_started", record: { fullName: "Mona", levelName: "First Secondary", trackName: null, groupName: null, participationType: "online_only" } }, error: null });
    const body = await (await v1.academy.GET(get(), { academyId: ACADEMY.id })).json();
    expect(body).toMatchObject({ academy: ACADEMY, start_year: 2026, access: "not_started", record: { full_name: "Mona" } });
    expect(called()[1]).toEqual(["get_my_student_academy", { p_slug: "nile" }]);
    expect((await v1.academy.GET(get(), { academyId: TRACK })).status).toBe(404);
    expect((await v1.academy.GET(get(), { academyId: "nile" })).status).toBe(404);
  });
});
