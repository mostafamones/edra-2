import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role");
});

const ACADEMY = "11111111-1111-4111-8111-111111111111";
const ASSIGNMENT = "22222222-2222-4222-8222-222222222222";
const RECORD = "33333333-3333-4333-8333-333333333333";
const QUESTION = "44444444-4444-4444-8444-444444444444";
const KEY = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const state = vi.hoisted(() => ({
  role: "admin" as string | null,
  assignmentAcademy: null as string | null,
  calls: [] as string[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/supabase/authority", () => ({
  bearerAuthority: async (token: string) => token !== "aaa.bbb.ccc" ? null : {
    userId: "user-1",
    db: {
      rpc: async (name: string) => {
        if (name === "consume_api_quota") return { data: { allowed: true }, error: null };
        state.calls.push(name);
        return { data: null, error: { code: "P0001", message: "forbidden" } };
      },
      from: (table: string) => {
        const chain: Record<string, unknown> = {};
        for (const name of ["select", "eq", "is"]) chain[name] = () => chain;
        chain.maybeSingle = async () => ({
          data: table === "assignments" ? (state.assignmentAcademy ? { academy_id: state.assignmentAcademy } : null)
            : table === "academy_memberships" ? (state.role ? { role: state.role } : null) : null,
          error: null,
        });
        return chain;
      },
    },
  },
  cookieAuthority: async () => null,
}));

import * as assignment from "@/lib/api/adapters/v1/assignments/[assignmentId]/handler.server";

const base = `http://app.edra.localhost:3000/api/v1/assignments/${ASSIGNMENT}`;
const send = (path: string, body: unknown, auth = true, extra: Record<string, string> = {}) => new Request(`${base}${path}`, {
  method: "POST", body: JSON.stringify(body),
  headers: { "content-type": "application/json", "idempotency-key": KEY, ...(auth ? { authorization: "Bearer aaa.bbb.ccc" } : {}), ...extra },
});
const correction = { kind: "exclusion", question_id: QUESTION, expected_scoring_revision: 1 };
const work = { expected_version: 1, status: "missing" };

beforeEach(() => {
  state.role = "admin";
  state.assignmentAcademy = ACADEMY;
  state.calls = [];
});

describe("bearer assignment corrections and work status routes", () => {
  it("reach the domain command for an academy member", async () => {
    expect((await assignment.corrections.POST(send("/corrections", correction), { assignmentId: ASSIGNMENT })).status).toBe(403);
    expect(state.calls).toEqual(["exclude_assignment_question"]);
    await assignment.work.POST(send(`/students/${RECORD}/work`, work), { assignmentId: ASSIGNMENT, recordId: RECORD });
    expect(state.calls).toEqual(["exclude_assignment_question", "record_assignment_work"]);
  });

  it("hide foreign assignments, refuse non-members, unauthenticated and mixed-credential callers", async () => {
    state.assignmentAcademy = null;
    expect((await assignment.corrections.POST(send("/corrections", correction), { assignmentId: ASSIGNMENT })).status).toBe(404);
    expect((await assignment.work.POST(send(`/students/${RECORD}/work`, work), { assignmentId: ASSIGNMENT, recordId: RECORD })).status).toBe(404);
    state.assignmentAcademy = ACADEMY;
    state.role = null;
    expect((await assignment.corrections.POST(send("/corrections", correction), { assignmentId: ASSIGNMENT })).status).toBe(403);
    expect((await assignment.work.POST(send(`/students/${RECORD}/work`, work), { assignmentId: ASSIGNMENT, recordId: RECORD })).status).toBe(403);
    expect((await assignment.corrections.POST(send("/corrections", correction, false), { assignmentId: ASSIGNMENT })).status).toBe(401);
    expect((await assignment.corrections.POST(send("/corrections", correction, true, { cookie: "edra-auth-v1=x" }), { assignmentId: ASSIGNMENT })).status).toBe(400);
    expect(state.calls).toEqual([]);
  });
});
