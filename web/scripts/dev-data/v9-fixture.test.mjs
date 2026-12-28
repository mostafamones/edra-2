import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { derivedKey } from "./lib.mjs";
import runV9Fixture, { params as v9Params } from "./scripts/v9-fixture.mjs";
import { DEFAULT_V9_FIXTURE_PATH, DEFAULT_V9_TEXT_PATH } from "../dev-academy/v9/compiler.mjs";

function makeMockContext({ apply = false, invocation = "11111111-2222-4333-8444-555555555555", academies = null } = {}) {
  const calls = [];
  const granted = academies ?? [
    { slug: "edra-v9-code", id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", runId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" },
    { slug: "edra-v9-math", id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", runId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" },
  ];
  const ctx = {
    apply,
    invocation,
    context: { academy: granted[0], academies: granted },
    key: (label) => derivedKey(invocation, label),
    log: () => {},
    async call(name, input = {}, options = {}) {
      calls.push({ name, input, academy: options.academy ?? granted[0].slug });
      switch (name) {
        case "staff":
          return [
            { account: "account:staff:owner", role: "owner", name: "Owner" },
            { account: "account:staff:head-admin", role: "head_admin", name: "Head Admin" },
            { account: "account:staff:admin", role: "admin", name: "Admin" },
            { account: "account:staff:instructor-1", role: "instructor", name: "Instructor 1" },
            { account: "account:staff:instructor-2", role: "instructor", name: "Instructor 2" },
          ];
        case "students":
          if (options.academy === "edra-v9-math") return [];
          return [
            { logicalId: "account:student:01", name: "Karim", studentRecordId: "10000000-0000-4000-8000-000000000001", participationType: "in_person" },
            { logicalId: "account:student:03", name: "Salma", studentRecordId: "10000000-0000-4000-8000-000000000003", participationType: "in_person" },
            { logicalId: "account:student:05", name: "Omar", studentRecordId: "10000000-0000-4000-8000-000000000005", participationType: "in_person" },
          ];
        case "groups":
          return {
            groups: [
              { id: "20000000-0000-4000-8000-000000000001", name: "Preparatory 3 A 1", levelId: "preparatory-3", trackId: null },
              { id: "20000000-0000-4000-8000-000000000002", name: "Preparatory 3 A 2", levelId: "preparatory-3", trackId: null },
            ],
            tracks: [],
          };
        case "lessons":
          return [
            { id: "30000000-0000-4000-8000-000000000001", title: "Lesson 1", state: "published", levelId: "preparatory-3" },
            { id: "30000000-0000-4000-8000-000000000002", title: "Lesson 2", state: "published", levelId: "preparatory-3" },
          ];
        case "concerns":
          return [{ id: "40000000-0000-4000-8000-000000000001", staffRoom: true, title: "Staff room" }];
        case "records.search":
          return [{ kind: input.kind, id: "50000000-0000-4000-8000-000000000001", label: `Mock ${input.kind}` }];
        case "shared-student.link":
          return apply ? { studentRecordId: "60000000-0000-4000-8000-000000000001" } : { planned: true };
        case "announcement-as.apply":
          return apply ? { state: input.action === "draft" ? "draft" : input.action === "schedule" ? "scheduled" : "published" } : { planned: true };
        case "announcement-activity.set":
        case "progress.set":
        case "concern.message":
        case "note.create":
          return apply ? { outcome: "applied" } : { planned: true };
        default:
          throw new Error(`Unexpected call: ${name}`);
      }
    },
  };
  return { ctx, calls };
}

describe("dev:data v9-fixture script", () => {
  it("previews in dry-run mode and applies idempotently with identical keys across reruns", async () => {
    const baseParams = {
      fixture: DEFAULT_V9_FIXTURE_PATH,
      text: DEFAULT_V9_TEXT_PATH,
      referenceDate: "2027-01-01",
      seed: v9Params.seed.default,
      secondary: "edra-v9-math",
    };

    const dry = makeMockContext({ apply: false });
    const dryReport = await runV9Fixture(dry.ctx, baseParams);
    assert.equal(dryReport.horizon.referenceDate, "2027-01-01");
    assert.equal(dryReport.externalDeliverySuppressed, true);
    assert.equal(dryReport.domains.sharedMultiAcademyStudent[0].linkOutcome, "planned");
    assert.ok(dryReport.domains.announcementsAndNotifications.announcements.length >= 6);
    assert.ok(dryReport.domains.concernsAndMessaging.length >= 5);
    assert.ok(dryReport.transactionalLoaderOnly.length >= 4);

    // Two applies with the same invocation produce identical idempotency keys on every write call.
    const runA = makeMockContext({ apply: true });
    const runB = makeMockContext({ apply: true });
    const resA = await runV9Fixture(runA.ctx, baseParams);
    const resB = await runV9Fixture(runB.ctx, baseParams);
    assert.equal(resA.domains.sharedMultiAcademyStudent[0].linkOutcome, "linked");
    assert.equal(resB.domains.sharedMultiAcademyStudent[0].linkOutcome, "linked");
    assert.equal(resA.domains.sharedMultiAcademyStudent[0].noteOutcome, "saved");
    const keysA = runA.calls.filter((c) => c.input?.key).map((c) => `${c.academy}:${c.name}:${c.input.key}`);
    const keysB = runB.calls.filter((c) => c.input?.key).map((c) => `${c.academy}:${c.name}:${c.input.key}`);
    assert.deepEqual(keysA, keysB);
    assert.ok(keysA.some((k) => k.startsWith("edra-v9-math:shared-student.link:")));
    assert.ok(keysA.some((k) => k.startsWith("edra-v9-code:concern.message:")));
  });

  it("enforces cross-academy grant isolation and rejects unsafe text payloads before writing", async () => {
    const { ctx, calls } = makeMockContext({ apply: true });
    await assert.rejects(
      () => runV9Fixture(ctx, { fixture: DEFAULT_V9_FIXTURE_PATH, referenceDate: "2027-01-01", seed: "edra-20-v1", secondary: "ungranted-slug" }),
      /not covered by the current CLI grant/,
    );
    await assert.rejects(
      () => runV9Fixture(ctx, { fixture: DEFAULT_V9_FIXTURE_PATH, referenceDate: "2027-01-01", seed: "edra-20-v1", secondary: "edra-v9-code" }),
      /must differ from the selected primary academy/,
    );

    const tmp = mkdtempSync(join(tmpdir(), "v9-unsafe-text-"));
    const unsafeTextPath = join(tmp, "unsafe-text.json");
    writeFileSync(unsafeTextPath, JSON.stringify({
      schema: "edra-dev-v9-text-payload",
      schemaVersion: 1,
      fixtureKey: "edra-v9-default",
      slots: [{ slotKey: "concern:staff-room:msg-01", kind: "concern_message", text: "Leak +201012345678", status: "hacked" }],
    }));
    await assert.rejects(
      () => runV9Fixture(ctx, { fixture: DEFAULT_V9_FIXTURE_PATH, text: unsafeTextPath, referenceDate: "2027-01-01", seed: "edra-20-v1" }),
      /V9 fixture validation failed/,
    );
    assert.equal(calls.length, 0, "no write or read calls should happen when validation fails");
  });
});
