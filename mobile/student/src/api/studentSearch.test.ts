import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { ApiError } from "./client.ts";
import { ApiStudentSearchService, decodeStudentSearch } from "./studentSearch.ts";

const A1 = "8f1d2c3b-1111-4222-8333-444455556666";
const U1 = "11111111-1111-4111-8111-111111111111";
const S1 = "22222222-2222-4222-8222-222222222222";
const L1 = "33333333-3333-4333-8333-333333333331";
const AS1 = "44444444-4444-4444-8444-444444444441";

test("decodeStudentSearch decodes valid snake_case payloads", () => {
  const decoded = decodeStudentSearch({
    query: "Essay",
    scope: { academy_id: null, type: "all" },
    academies: [{ id: A1, name: "Atlas English", slug: "atlas", access: "active", status: "ok" }],
    lessons: [
      {
        kind: "unit",
        id: U1,
        academy_id: A1,
        academy_name: "Atlas English",
        title: "Essay structure",
        artwork: { id: "languages/open-book", color: "#5B21B6" },
        completed_count: 1,
        total_count: 3,
      },
      {
        kind: "section",
        id: S1,
        unit_id: U1,
        unit_title: "Essay structure",
        academy_id: A1,
        academy_name: "Atlas English",
        title: "Drafting",
        artwork: null,
      },
      {
        kind: "lesson",
        id: L1,
        academy_id: A1,
        academy_name: "Atlas English",
        title: "Planning an essay",
        unit_id: U1,
        unit_title: "Essay structure",
        section_id: S1,
        section_title: "Drafting",
        state: "resume",
        lock_reason: null,
        openable: true,
        artwork: null,
      },
    ],
    work: [
      {
        kind: "assignment",
        id: AS1,
        academy_id: A1,
        academy_name: "Atlas English",
        title: "Essay planning",
        due_at: "2026-12-20T18:00:00Z",
        submitted: false,
        blocked_reason: null,
        lesson_title: "Planning an essay",
      },
    ],
    recent_units: [],
    authorized: null,
    truncated: false,
  });

  assert.ok(decoded);
  assert.equal(decoded.lessons.length, 3);
  assert.equal(decoded.work.length, 1);
  assert.equal(decoded.lessons[1]?.kind, "section");
});

test("decodeStudentSearch supports notes scope and rejects unknown item kinds", () => {
  const notesPage = decodeStudentSearch({
    query: "Essay",
    scope: { academy_id: null, type: "notes" },
    academies: [],
    lessons: [],
    work: [],
    notes: [
      {
        kind: "academic_note",
        id: L1,
        academy_id: A1,
        academy_name: "Atlas",
        title: "Academic note",
        preview: "Strong essay thesis.",
        author_name: "Ms. Salma",
        created_at: "2026-12-15T09:00:00Z",
        updated_at: null,
        read: false,
      },
    ],
    recent_units: [],
    authorized: null,
    truncated: false,
  });
  assert.ok(notesPage);
  assert.equal(notesPage.scope.type, "notes");
  assert.equal(notesPage.notes.length, 1);
  assert.equal(notesPage.notes[0]?.kind, "academic_note");

  assert.equal(
    decodeStudentSearch({
      query: "Essay",
      scope: { academy_id: null, type: "all" },
      academies: [],
      lessons: [{ kind: "note", id: L1, academy_id: A1, academy_name: "Atlas", title: "Private note", artwork: null }],
      work: [],
      recent_units: [],
      authorized: null,
      truncated: false,
    }),
    null,
  );
});

test("ApiStudentSearchService builds query params and maps errors", async () => {
  const calls: Array<{ path: string; query?: Record<string, string> }> = [];
  const fakeApi = {
    get: async <T,>(path: string, options: { query?: Record<string, string>; decode: (body: unknown) => T }) => {
      calls.push({ path, query: options.query });
      if (options.query?.q === "rate") {
        throw new ApiError("rejected", {
          failure: {
            status: 429,
            code: "THROTTLED",
            message: "Slow down",
            requestId: null,
            retryAfter: 60,
            details: null,
          },
        });
      }
      if (options.query?.q === "staff") {
        throw new ApiError("forbidden", {
          failure: {
            status: 403,
            code: "STUDENT_ACCOUNT_REQUIRED",
            message: "Students only",
            requestId: null,
            retryAfter: null,
            details: null,
          },
        });
      }
      return options.decode({
        query: "Essay",
        scope: { academy_id: A1, type: "work" },
        academies: [],
        lessons: [],
        work: [],
        recent_units: [],
        authorized: null,
        truncated: false,
      });
    },
  };

  const service = new ApiStudentSearchService(fakeApi as never);
  const scope = new AccountScope("user-1");

  const ok = await service.search({ scope, query: "  Essay  ", type: "work", academyId: A1 });
  assert.equal(ok.ok, true);
  assert.deepEqual(calls[0], { path: "/api/v1/student/search", query: { q: "Essay", type: "work", academy_id: A1 } });

  const invalidId = await service.search({ scope, query: "Essay", type: "all", academyId: "not-a-uuid" });
  assert.deepEqual(invalidId, { ok: false, error: "not_found" });

  const throttled = await service.search({ scope, query: "rate", type: "all" });
  assert.deepEqual(throttled, { ok: false, error: "rate_limited" });

  const blocked = await service.search({ scope, query: "staff", type: "all" });
  assert.deepEqual(blocked, { ok: false, error: "student_required" });
});
