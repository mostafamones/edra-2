import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co"));

const ACADEMY = "11111111-1111-4111-8111-111111111111";
const SESSION = "22222222-2222-4222-8222-222222222222";
const KEY = "44444444-4444-4444-8444-444444444444";
const TOKEN = "aaa.bbb.ccc";

type Rpc = { data: unknown; error: { code?: string; message?: string } | null };
const state = vi.hoisted(() => ({
  role: "admin" as string | null,
  academy: "11111111-1111-4111-8111-111111111111" as string | null,
  archive: { data: null, error: null } as Rpc,
  calls: [] as { name: string; args: unknown }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => {
    if (token !== "aaa.bbb.ccc") return null;
    return {
      userId: "user-1",
      db: {
        from: () => {
          const chain = { select: () => chain, eq: () => chain, is: () => chain, maybeSingle: async () => ({ data: state.role ? { role: state.role } : null }) };
          return chain;
        },
        rpc: async (name: string, args: unknown) => {
          state.calls.push({ name, args });
          if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
          if (name === "session_academy") return { data: state.academy, error: null };
          if (name === "archive_session" || name === "restore_session") return state.archive;
          throw new Error(`unexpected rpc ${name}`);
        },
      },
    };
  },
  cookieAuthority: async () => null,
}));

import { ARCHIVE, OPTIONS, RESTORE } from "@/lib/api/adapters/v1/sessions/[sessionId]/archive/handler.server";

const archived = (outcome: string, archivedAt: string | null) => ({
  outcome,
  session: { id: SESSION, metadata_version: 3, state: "ended", ended_at: "2030-01-01T11:00:00Z", end_reason: "manual", archived_at: archivedAt, archived_by_name: archivedAt ? "U" : null, archive_note: null },
  ended_live: false, stopped_effects: 0, replayed: false,
});

function call(action: "archive" | "restore", init: { headers?: Record<string, string>; body?: unknown } = {}) {
  const headers = new Headers({ "content-type": "application/json", authorization: `Bearer ${TOKEN}`, "idempotency-key": KEY, ...init.headers });
  const request = new Request(`http://app.edra.localhost:3000/api/v1/sessions/${SESSION}/${action}`, {
    method: "POST", headers, body: JSON.stringify(init.body ?? { expected_version: 2 }),
  });
  return (action === "archive" ? ARCHIVE : RESTORE)(request as never, { params: Promise.resolve({ sessionId: SESSION }) });
}

beforeEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co");
  state.role = "admin";
  state.academy = ACADEMY;
  state.archive = { data: archived("archived", "2030-01-02T00:00:00Z"), error: null };
  state.calls = [];
});

describe("POST /api/v1/sessions/{id}/archive and /restore", () => {
  it("archives with the expected version and Idempotency-Key, in the session's academy", async () => {
    const response = await call("archive", { body: { expected_version: 2, note: "Wrong group" } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: "archived", replayed: false, ended_live: false, session: { id: SESSION, metadata_version: 3, session_archived_at: "2030-01-02T00:00:00Z" } });
    expect(state.calls.find((c) => c.name === "archive_session")?.args).toEqual({
      p_academy_id: ACADEMY, p_session_id: SESSION, p_expected_version: 2, p_key: KEY, p_note: "Wrong group",
    });
  });

  it("restores without a note", async () => {
    state.archive = { data: archived("restored", null), error: null };
    const response = await call("restore");
    expect(await response.json()).toMatchObject({ outcome: "restored", session: { session_archived_at: null } });
    expect(state.calls.find((c) => c.name === "restore_session")?.args).toEqual({ p_academy_id: ACADEMY, p_session_id: SESSION, p_expected_version: 2, p_key: KEY });
  });

  it("passes a stale version through as outcome conflict", async () => {
    state.archive = { data: archived("conflict", null), error: null };
    expect(await (await call("archive")).json()).toMatchObject({ outcome: "conflict", session: { metadata_version: 3 } });
  });

  it("requires a UUID Idempotency-Key and a strict body", async () => {
    expect((await call("archive", { headers: { "idempotency-key": "nope" } })).status).toBe(400);
    expect((await call("archive", { body: { expected_version: 0 } })).status).toBe(400);
    expect((await call("restore", { body: { expected_version: 2, note: "x" } })).status).toBe(400);
    expect(state.calls.some((c) => c.name === "archive_session" || c.name === "restore_session")).toBe(false);
  });

  it("hides sessions outside the caller's academies", async () => {
    state.academy = null;
    expect((await call("archive")).status).toBe(404);
  });

  it("maps database refusals to API errors", async () => {
    state.archive = { data: null, error: { code: "P0001", message: "forbidden" } };
    expect((await call("archive")).status).toBe(403);
    state.archive = { data: null, error: { code: "P0001", message: "year_unavailable" } };
    expect(await (await call("archive")).json()).toMatchObject({ error: { code: "YEAR_CLOSED" } });
  });

  it("advertises POST in preflight", () => {
    const response = OPTIONS(new Request(`http://app.edra.localhost:3000/api/v1/sessions/${SESSION}/archive`, { method: "OPTIONS" }));
    expect(response.status).toBe(204);
  });
});
