import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { decryptSecret } from "./credentials.mjs";
import { refreshScenario } from "./refresh.mjs";
import { scenarioHash } from "./registry.mjs";
import { buildScenario, validateScenario } from "./scenario.mjs";
import {
  buildOfflineTextPayload,
  compileV9Fixture,
  deriveV9Id,
  loadDefaultV9Fixture,
  loadDefaultV9TextPayload,
  resolveV9Horizon,
} from "./v9/compiler.mjs";
import {
  assertLocalOnly,
  listLocalCredentialBundles,
  maskPhone,
  reissueStudentCredentials,
  resolveProtectedCredentialPath,
  revokeStudentCredentials,
  selectStudentAccounts,
} from "./v9/credentials-flow.mjs";
import { V9_DOMAINS, V9_RECIPE_VERSION, checkTextSafety, validateV9FixtureSchema, validateV9TextPayload } from "./v9/schema.mjs";
import { assessAcademySlugRename, validateAcademySlug } from "./v9/slug-rename.mjs";
import {
  DEFAULT_GOOGLE_MODEL,
  buildTextGenerationPrompt,
  extractJsonFromModelOutput,
  generateV9TextPayload,
} from "./v9/text-generator.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const V9_CLI = join(HERE, "v9", "cli.mjs");
const DEV_ACADEMY_CLI = join(HERE, "cli.mjs");
const clone = (value) => JSON.parse(JSON.stringify(value));

const BASE_V8 = buildScenario({ recipeVersion: "edra-dev-v8", referenceDate: "2026-12-20", seed: "edra-20-v1" });
const BASE_V9_SCENARIO = { ...BASE_V8, config: { ...BASE_V8.config, recipeVersion: V9_RECIPE_VERSION } };

describe("V9 fixture schema validation", () => {
  it("accepts the checked-in sample fixture and matching text payload with zero raw UUIDs", () => {
    const fixture = loadDefaultV9Fixture();
    const text = loadDefaultV9TextPayload();
    const schemaCheck = validateV9FixtureSchema(fixture);
    assert.equal(schemaCheck.valid, true, JSON.stringify(schemaCheck.errors));

    const compiled = compileV9Fixture({
      fixture,
      scenario: BASE_V9_SCENARIO,
      textPayload: text,
      referenceDate: "2026-12-20",
      seed: "edra-20-v1",
    });
    assert.equal(compiled.valid, true, JSON.stringify(compiled.errors));
    assert.equal(JSON.stringify(fixture).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i), null);
  });

  it("rejects wrong schema version, unknown keys, raw UUIDs, invalid coupon codes, owner developerRole, and disabled delivery suppression", () => {
    const badVersion = clone(loadDefaultV9Fixture());
    badVersion.schemaVersion = 99;
    assert.equal(validateV9FixtureSchema(badVersion).valid, false);

    const badExtra = clone(loadDefaultV9Fixture());
    badExtra.unexpectedTopKey = true;
    assert.ok(validateV9FixtureSchema(badExtra).errors.some((e) => e.code === "unknown_key"));

    const rawUuid = clone(loadDefaultV9Fixture());
    rawUuid.domains.concernsAndMessaging.concerns[0].key = "11111111-2222-4333-8444-555555555555";
    assert.ok(validateV9FixtureSchema(rawUuid).errors.some((e) => e.code === "raw_uuid_forbidden"));

    const badCoupon = clone(loadDefaultV9Fixture());
    badCoupon.domains.paymentsAndEntitlements.coupons[0].code = "BAD-0001"; // invalid chars (hyphen + 0 + 1)
    assert.equal(validateV9FixtureSchema(badCoupon).valid, false);

    const ownerDev = clone(loadDefaultV9Fixture());
    ownerDev.academies.primary.developerRole = "owner";
    assert.ok(validateV9FixtureSchema(ownerDev).errors.some((e) => e.code === "invalid_developer_role"));

    const unsuppressed = clone(loadDefaultV9Fixture());
    unsuppressed.domains.announcementsAndNotifications.externalDeliverySuppressed = false;
    assert.equal(validateV9FixtureSchema(unsuppressed).valid, false);
  });
});

describe("V9 deterministic output, horizon default, and all eight domains", () => {
  it("produces byte-identical edra-dev-v9 output and derived IDs for identical inputs, separated from fixture JSON", () => {
    const a = buildScenario({ recipeVersion: V9_RECIPE_VERSION, referenceDate: "2026-12-20", seed: "edra-20-v1" });
    const b = buildScenario({ recipeVersion: V9_RECIPE_VERSION, referenceDate: "2026-12-20", seed: "edra-20-v1" });
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    assert.equal(scenarioHash(a), scenarioHash(b));
    assert.equal(validateScenario(a).valid, true);
    assert.equal(a.v9.metadata.planHash, b.v9.metadata.planHash);
    assert.equal(a.v9.metadata.invocationId, b.v9.metadata.invocationId);
    assert.equal(a.v9.metadata.horizon.source, "explicit");

    // Different seed produces distinct derived IDs without mutating fixture logical keys.
    const id1 = deriveV9Id(V9_RECIPE_VERSION, "seed-a", "concern:staff-room");
    const id2 = deriveV9Id(V9_RECIPE_VERSION, "seed-b", "concern:staff-room");
    assert.notEqual(id1, id2);
    assert.equal(id1, deriveV9Id(V9_RECIPE_VERSION, "seed-a", "concern:staff-room"));
  });

  it("defaults reference horizon to execution clock (e.g. Jan 1) and stays idempotent across reruns on the same day", () => {
    const jan1Morning = new Date("2027-01-01T07:30:00.000Z");
    const jan1Evening = new Date("2027-01-01T19:45:00.000Z");
    const jan2Morning = new Date("2027-01-02T07:30:00.000Z");

    const h1 = resolveV9Horizon({ now: jan1Morning });
    assert.equal(h1.referenceDate, "2027-01-01");
    assert.equal(h1.historyThroughDate, "2026-12-31");
    assert.equal(h1.source, "execution_clock");

    const runMorning = buildScenario({ recipeVersion: V9_RECIPE_VERSION, now: jan1Morning });
    const runEvening = buildScenario({ recipeVersion: V9_RECIPE_VERSION, now: jan1Evening });
    const runNextDay = buildScenario({ recipeVersion: V9_RECIPE_VERSION, now: jan2Morning });

    assert.equal(runMorning.config.referenceDate, "2027-01-01");
    assert.equal(runMorning.config.horizon.source, "execution_clock");
    assert.equal(runMorning.config.horizon.historyThroughDate, "2026-12-31");
    assert.equal(scenarioHash(runMorning), scenarioHash(runEvening), "same horizon day must be idempotent");
    assert.equal(runMorning.v9.metadata.invocationId, runEvening.v9.metadata.invocationId);
    assert.notEqual(runMorning.v9.metadata.invocationId, runNextDay.v9.metadata.invocationId, "new horizon day advances invocationId");

    // Future-dated scheduled announcement and upcoming exam shift cleanly relative to Jan 1.
    const scheduled = runMorning.v9.domains.announcementsAndNotifications.announcements.find((a) => a.state === "scheduled");
    assert.ok(scheduled.scheduledFor.startsWith("2027-01-03"), `expected Jan 3 scheduled announcement, got ${scheduled.scheduledFor}`);
    const upcoming = runMorning.v9.domains.questionBankAndOnlineExams.onlineExams.find((e) => e.mode === "upcoming");
    assert.ok(upcoming.opensAt.startsWith("2027-01-04"), `expected Jan 4 upcoming exam, got ${upcoming.opensAt}`);

    // Refresh scenario for v9 also defaults to execution clock when referenceDate is omitted.
    const refreshed = refreshScenario(
      { recipe_version: "edra-dev-v8", identity_recipe: "edra-dev-v7", seed: "edra-20-v1", student_count: 309 },
      { recipe: V9_RECIPE_VERSION, now: jan1Morning },
    );
    assert.equal(refreshed.config.referenceDate, "2027-01-01");
    assert.equal(refreshed.config.recipeVersion, V9_RECIPE_VERSION);
  });

  it("exercises all eight domains and gives the shared student isolated records in two academies", () => {
    const scenario = buildScenario({ recipeVersion: V9_RECIPE_VERSION, referenceDate: "2026-12-20" });
    for (const domain of V9_DOMAINS) {
      assert.ok(scenario.v9.domains[domain], `missing domain ${domain}`);
    }
    const d = scenario.v9.domains;
    // Domain 1: Shared multi-academy student
    assert.equal(d.sharedMultiAcademyStudent.students.length, 1);
    const shared = d.sharedMultiAcademyStudent.students[0];
    assert.equal(shared.personaKey, "shared:karim");
    assert.notEqual(shared.primaryAcademy.academyId, shared.secondaryAcademy.academyId);
    assert.notEqual(shared.primaryAcademy.annualRecordId, shared.secondaryAcademy.annualRecordId);
    assert.notEqual(shared.primaryAcademy.profileId, shared.secondaryAcademy.profileId);
    assert.equal(shared.externalDeliverySuppressed, true);
    assert.equal(shared.secondaryAcademy.activity.lessonStates.length, 2);

    // Domain 2: Student and parent access
    assert.ok(d.studentAndParentAccess.accessGrants.some((g) => g.state === "active"));
    assert.ok(d.studentAndParentAccess.accessGrants.some((g) => g.state === "expired"));
    assert.ok(d.studentAndParentAccess.accessGrants.some((g) => g.state === "revoked"));
    assert.ok(d.studentAndParentAccess.selfServeExtensions.length >= 1);
    assert.ok(d.studentAndParentAccess.parentReportLinks.some((p) => p.academyKey === "academy:secondary"));

    // Domain 3: Announcements and notifications
    const states = new Set(d.announcementsAndNotifications.announcements.map((a) => a.state));
    assert.deepEqual([...states].sort(), ["draft", "published", "scheduled", "withdrawn"]);
    assert.ok(d.announcementsAndNotifications.announcements.some((a) => a.correctionTitle && a.correctionBody));
    assert.ok(d.announcementsAndNotifications.notifications.every((n) => n.externalDeliverySuppressed === true));

    // Domain 4: Concerns and messaging
    const concernKinds = new Set(d.concernsAndMessaging.concerns.map((c) => c.kind));
    assert.deepEqual([...concernKinds].sort(), ["direct", "formal", "staff_room"]);
    assert.ok(d.concernsAndMessaging.concerns.every((c) => c.messages.every((m) => typeof m.body === "string" && m.body.length > 0)));

    // Domain 5: Question bank and online exams
    assert.ok(d.questionBankAndOnlineExams.collections.length >= 3);
    assert.ok(d.questionBankAndOnlineExams.questions.some((q) => q.kind === "multiple_choice"));
    assert.ok(d.questionBankAndOnlineExams.questions.some((q) => q.kind === "written_work"));
    assert.deepEqual(d.questionBankAndOnlineExams.onlineExams.map((e) => e.mode).sort(), ["online_auto", "online_mixed", "open", "upcoming"]);

    // Domain 6: Payments and entitlements
    assert.deepEqual(d.paymentsAndEntitlements.coupons.map((c) => c.state).sort(), ["available", "redeemed", "revoked"]);
    assert.ok(d.paymentsAndEntitlements.redemptions.length >= 1);
    assert.ok(d.paymentsAndEntitlements.entitlementChains[0].steps.length >= 2);

    // Domain 7: Lifecycle edge cases
    assert.ok(d.lifecycleEdgeCases.suspensionEvents.some((e) => e.action === "suspended"));
    assert.ok(d.lifecycleEdgeCases.suspensionEvents.some((e) => e.action === "restored"));
    assert.ok(d.lifecycleEdgeCases.archivedStudents.length >= 1);
    assert.ok(d.lifecycleEdgeCases.resultCorrections.length >= 1);
    assert.ok(d.lifecycleEdgeCases.academicNotes.some((n) => n.deleted));

    // Domain 8: Staff roles and workflows
    assert.deepEqual([...new Set(d.staffRolesAndWorkflows.roleAssignments.map((r) => r.role))].sort(), ["admin", "head_admin", "instructor", "owner"]);
    assert.ok(d.staffRolesAndWorkflows.suspendedStaff.length >= 1);
    assert.deepEqual(d.staffRolesAndWorkflows.invitations.map((i) => i.status).sort(), ["accepted", "pending", "revoked"]);
    assert.ok(d.staffRolesAndWorkflows.workflowChecks.length >= 6);
  });
});

describe("V9 reference resolution, date bounds, RLS, and cross-academy isolation", () => {
  const compile = (mutate) => {
    const fixture = clone(loadDefaultV9Fixture());
    mutate(fixture);
    return compileV9Fixture({ fixture, scenario: BASE_V9_SCENARIO, referenceDate: "2026-12-20", seed: "edra-20-v1" });
  };

  it("rejects unresolved logical references", () => {
    const res = compile((f) => {
      f.domains.studentAndParentAccess.accessGrants[0].studentKey = "student:999";
    });
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.code === "unknown_student"));
  });

  it("rejects cross-academy concern links, cross-academy students, and multi-academy staff accounts", () => {
    const badConcern = compile((f) => {
      f.domains.concernsAndMessaging.concerns[1].linkedRecords[0].academyKey = "academy:secondary";
    });
    assert.equal(badConcern.valid, false);
    assert.ok(badConcern.errors.some((e) => e.code === "cross_academy_record_link"));

    const badSecondaryStudent = compile((f) => {
      f.domains.studentAndParentAccess.parentReportLinks[2].studentKey = "student:03"; // not shared into academy:secondary
    });
    assert.equal(badSecondaryStudent.valid, false);
    assert.ok(badSecondaryStudent.errors.some((e) => e.code === "cross_academy_student"));

    const badSharedStaff = compile((f) => {
      f.domains.staffRolesAndWorkflows.roleAssignments.push({
        staffKey: "staff:instructor-1",
        academyKey: "academy:secondary",
        role: "instructor",
      });
    });
    assert.equal(badSharedStaff.valid, false);
    assert.ok(badSharedStaff.errors.some((e) => e.code === "staff_cross_academy_forbidden"));
  });

  it("enforces role/RLS boundaries (instructor scope, management-only actions, suspended staff)", () => {
    const outOfScope = compile((f) => {
      const instAnn = f.domains.announcementsAndNotifications.announcements.find((a) => a.key === "announcement:instructor-scoped");
      instAnn.targets = [{ kind: "group", targetKey: "group:prep-3-a-2" }]; // outside instructor-1 scope
    });
    assert.equal(outOfScope.valid, false);
    assert.ok(outOfScope.errors.some((e) => e.code === "rls_instructor_out_of_scope"));

    const instructorSuspends = compile((f) => {
      f.domains.lifecycleEdgeCases.suspensionEvents[0].actorStaffKey = "staff:instructor-1";
    });
    assert.equal(instructorSuspends.valid, false);
    assert.ok(instructorSuspends.errors.some((e) => e.code === "rls_forbidden"));

    const suspendedActs = compile((f) => {
      // staff:instructor-3 is suspended at dayOffset -2 09:00
      f.domains.lifecycleEdgeCases.academicNotes[0].authorStaffKey = "staff:instructor-3";
      f.domains.lifecycleEdgeCases.academicNotes[0].recordedAt = { dayOffset: -1, time: "12:00" };
    });
    assert.equal(suspendedActs.valid, false);
    assert.ok(suspendedActs.errors.some((e) => e.code === "suspended_staff_actor"));
  });

  it("enforces horizon date bounds and enrollment eligibility", () => {
    const futureHistorical = compile((f) => {
      f.domains.announcementsAndNotifications.announcements.find((a) => a.key === "announcement:academy-welcome").publishedAt = { dayOffset: 1, time: "10:00" };
    });
    assert.equal(futureHistorical.valid, false);
    assert.ok(futureHistorical.errors.some((e) => e.code === "after_reference_horizon"));

    const pastScheduled = compile((f) => {
      f.domains.announcementsAndNotifications.announcements.find((a) => a.key === "announcement:scheduled-exam").scheduledFor = { dayOffset: -1, time: "10:00" };
    });
    assert.equal(pastScheduled.valid, false);
    assert.ok(pastScheduled.errors.some((e) => e.code === "before_reference_horizon"));

    const outsideYear = compile((f) => {
      f.domains.lifecycleEdgeCases.academicNotes[0].recordedAt = { iso: "2025-01-10T10:00:00.000Z" };
    });
    assert.equal(outsideYear.valid, false);
    assert.ok(outsideYear.errors.some((e) => e.code === "outside_academic_year"));
  });
});

describe("V9 bounded AI text generator, redaction/safety checks, and offline fallback", () => {
  const compiled = compileV9Fixture({
    fixture: loadDefaultV9Fixture(),
    scenario: BASE_V9_SCENARIO,
    referenceDate: "2027-01-01",
    seed: "edra-20-v1",
  }).compiled;

  it("works offline with empty env and grounds fallback text in the effective horizon date", async () => {
    const result = await generateV9TextPayload({ compiled, mode: "offline", env: {} });
    assert.equal(result.mode, "offline");
    assert.equal(result.model, null);
    assert.equal(result.payload.horizon.referenceDate, "2027-01-01");
    assert.equal(result.payload.slots.length, compiled.textSlots.length);
    assert.equal(validateV9TextPayload(result.payload, compiled.textSlots).valid, true);
    assert.ok(result.payload.slots.some((s) => s.text.includes("2027-01-01") || s.text.includes("2026-12-31")));
  });

  it("fails clearly when API key is missing in model mode without leaking secrets", async () => {
    await assert.rejects(
      () => generateV9TextPayload({ compiled, mode: "model", env: {} }),
      /GOOGLE_GENERATIVE_AI_API_KEY is required/,
    );
  });

  it("sends redacted chronological context to configured gemma-4-31b-it via x-goog-api-key header and validates fenced JSON output", async () => {
    const validOffline = buildOfflineTextPayload({
      fixtureKey: compiled.fixtureKey,
      horizon: compiled.metadata.horizon,
      textSlots: compiled.textSlots,
    });
    let capturedUrl = null;
    let capturedHeaders = null;
    let capturedBody = null;
    const fakeKey = "test-placeholder-key-not-real";

    const fetcher = async (url, init) => {
      capturedUrl = url;
      capturedHeaders = init.headers;
      capturedBody = JSON.parse(init.body);
      assert.ok(init.signal, "must pass timeout AbortSignal");
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            finishReason: "STOP",
            content: { parts: [{ text: `\`\`\`json\n${JSON.stringify(validOffline)}\n\`\`\`` }] },
          }],
          usageMetadata: { promptTokenCount: 400, candidatesTokenCount: 250 },
        }),
      };
    };

    const res = await generateV9TextPayload({
      compiled,
      mode: "model",
      env: { GOOGLE_GENERATIVE_AI_API_KEY: fakeKey, GOOGLE_GENERATIVE_AI_MODEL: DEFAULT_GOOGLE_MODEL },
      fetcher,
    });

    assert.equal(res.mode, "model");
    assert.equal(res.model, "gemma-4-31b-it");
    assert.match(capturedUrl, /models\/gemma-4-31b-it:generateContent$/);
    assert.equal(capturedUrl.includes(fakeKey), false, "API key must never be in URL");
    assert.equal(capturedHeaders["x-goog-api-key"], fakeKey);
    const promptText = capturedBody.contents[0].parts[0].text;
    assert.ok(promptText.includes('"effectiveDate": "2027-01-01"'));
    assert.ok(promptText.includes("priorMessages"));
    assert.equal(checkTextSafety(promptText, "prompt").length, 0, "outbound prompt must pass redaction safety");
  });

  it("rejects malformed JSON, structural fields, raw UUIDs, phones, emails, secrets, and SQL/script injection in model output", async () => {
    const makeReply = (text, finishReason = "STOP", status = 200) => async () => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => ({ candidates: [{ finishReason, content: { parts: [{ text }] } }] }),
    });
    const env = { GOOGLE_GENERATIVE_AI_API_KEY: "test-placeholder-key-not-real" };

    // Malformed JSON
    await assert.rejects(() => generateV9TextPayload({ compiled, mode: "model", env, fetcher: makeReply("{not-json") }), /not valid JSON/);

    // Truncated finishReason
    await assert.rejects(() => generateV9TextPayload({ compiled, mode: "model", env, fetcher: makeReply("{}", "MAX_TOKENS") }), /did not finish cleanly/);

    // Rate limit HTTP 429
    await assert.rejects(() => generateV9TextPayload({ compiled, mode: "model", env, fetcher: makeReply("{}", "STOP", 429) }), /HTTP 429/);

    // Structural field injected by model
    const structural = buildOfflineTextPayload({ fixtureKey: compiled.fixtureKey, horizon: compiled.metadata.horizon, textSlots: compiled.textSlots });
    structural.slots[0].status = "published";
    structural.slots[0].amount = 500;
    await assert.rejects(
      () => generateV9TextPayload({ compiled, mode: "model", env, fetcher: makeReply(JSON.stringify(structural)) }),
      /forbidden_structural_field/,
    );

    // Unsafe content checks
    const unsafeSamples = [
      ["uuid", "Check record 11111111-2222-4333-8444-555555555555 now."],
      ["phone", "Call parent on +201012345678 immediately."],
      ["email", "Reply to student@example.com for details."],
      ["secret", "Use token AIzaSyFakeKeyMaterial1234567890abcd to sign in."],
      ["injection", "Hello <script>alert(1)</script> DROP TABLE academies;"],
    ];
    for (const [label, text] of unsafeSamples) {
      const bad = buildOfflineTextPayload({ fixtureKey: compiled.fixtureKey, horizon: compiled.metadata.horizon, textSlots: compiled.textSlots });
      bad.slots[0].text = text;
      const check = validateV9TextPayload(bad, compiled.textSlots);
      assert.equal(check.valid, false, `expected ${label} sample to be rejected`);
    }

    // Missing or invented slot rejected
    const missing = buildOfflineTextPayload({ fixtureKey: compiled.fixtureKey, horizon: compiled.metadata.horizon, textSlots: compiled.textSlots });
    missing.slots.pop();
    assert.ok(validateV9TextPayload(missing, compiled.textSlots).errors.some((e) => e.code === "missing_slot"));

    assert.equal(extractJsonFromModelOutput('```json\n{"ok":true}\n```').ok, true);
    assert.ok(buildTextGenerationPrompt({ fixtureKey: compiled.fixtureKey, horizon: compiled.metadata.horizon, textSlots: compiled.textSlots }).includes("STRICT BOUNDARIES"));
  });
});

describe("V9 secure local-only student credential reissue, redaction, and revocation", () => {
  const PROJECT = "fgbcjlibwgxylfwmocgx";
  const RUN_PRIMARY = "11111111-1111-4111-8111-111111111111";
  const RUN_SECONDARY = "22222222-2222-4222-8222-222222222222";
  const KARIM_USER = "33333333-3333-4333-8333-333333333333";
  const OTHER_USER = "44444444-4444-4444-8444-444444444444";
  const KEY = Buffer.alloc(32, 7);

  const sampleStudents = [
    {
      logical_id: "account:student:shared-01",
      kind: "student",
      state: "loaded",
      user_id: KARIM_USER,
      display_name: "Karim Hassan Ali",
      phone: "+201012345678",
      annual_student_record_id: "55555555-5555-4555-8555-555555555555",
      source_run_id: RUN_PRIMARY,
      owning_run_id: RUN_PRIMARY,
      shared: true,
      academies: ["edra-v9-code", "edra-v9-math"],
      source_ready: true,
    },
    {
      logical_id: "account:student:02",
      kind: "student",
      state: "loaded",
      user_id: OTHER_USER,
      display_name: "Nour Adel Samir",
      phone: "+201198765432",
      annual_student_record_id: "66666666-6666-4666-8666-666666666666",
      source_run_id: null,
      owning_run_id: RUN_SECONDARY,
      shared: false,
      academies: ["edra-v9-math"],
      source_ready: true,
    },
  ];

  it("refuses CI/production environments and refuses paths inside the repository checkout", () => {
    assert.throws(() => assertLocalOnly({ CI: "true" }), /local-only and refused in CI/);
    assert.throws(() => assertLocalOnly({ GITHUB_ACTIONS: "true" }), /local-only and refused in CI/);
    assert.throws(() => assertLocalOnly({ NODE_ENV: "production" }), /refused in production/);

    const repoRoot = mkdtempSync(join(tmpdir(), "edra-repo-"));
    assert.throws(
      () => resolveProtectedCredentialPath({ outFile: join(repoRoot, "web", "creds.json"), slug: "code", repoRoot }),
      /outside the repository checkout/,
    );
    assert.equal(maskPhone("+201012345678"), "+2010******78");
    assert.equal(selectStudentAccounts(sampleStudents, { persona: "shared:karim" })[0].logical_id, "account:student:shared-01");
    assert.equal(selectStudentAccounts(sampleStudents, { persona: "all" }).length, 2);
  });

  it("reissues fresh passwords for shared Karim, seals with owning run AAD, writes 0600 file outside repo, redacts stdout, and revokes cleanly", async () => {
    const configHome = mkdtempSync(join(tmpdir(), "edra-xdg-"));
    const repoRoot = mkdtempSync(join(tmpdir(), "edra-repo-"));
    const env = { XDG_CONFIG_HOME: configHome };
    const sqlLog = [];
    const authUpdates = [];

    const runSql = async (sql) => {
      sqlLog.push(sql);
      if (sql.includes("with target_run as")) {
        return [{
          result: {
            run: { id: RUN_SECONDARY, project_ref: PROJECT, academy_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", state: "ready", locked: false, academy_slug: "edra-v9-math", academy_name: "Edra V9 Math" },
            students: sampleStudents,
          },
        }];
      }
      if (sql.includes("update edra_private.dev_accounts")) {
        return [{ result: { updated: 2 } }];
      }
      throw new Error(`unexpected SQL: ${sql.slice(0, 60)}`);
    };
    const admin = {
      auth: {
        admin: {
          updateUserById: async (userId, payload) => {
            authUpdates.push({ userId, password: payload.password });
            return { error: null };
          },
        },
      },
    };
    const target = { projectRef: PROJECT, url: "https://example.supabase.co", serviceKey: "unused" };

    // 1. Dry-run writes nothing
    const dry = await reissueStudentCredentials({
      runSql, admin, target, key: KEY, slug: "edra-v9-math", persona: "shared:karim", apply: false, env, repoRoot,
    });
    assert.equal(dry.applied, false);
    assert.equal(authUpdates.length, 0);
    assert.equal(dry.students[0].passwordRedacted, true);
    assert.equal(dry.students[0].maskedPhone, "+2010******78");
    assert.equal("password" in dry.students[0], false);

    // 2. Apply reissues password, seals with owning primary run AAD, writes 0600 file, redacts result
    const issuedPassword = "fresh-csprng-password-v9-test";
    const applied = await reissueStudentCredentials({
      runSql, admin, target, key: KEY, slug: "edra-v9-math", persona: "shared:karim", apply: true, env, repoRoot,
      passwordGenerator: () => issuedPassword,
    });
    assert.equal(applied.applied, true);
    assert.equal(authUpdates.length, 1);
    assert.equal(authUpdates[0].userId, KARIM_USER);
    assert.equal(JSON.stringify(applied).includes(issuedPassword), false, "plaintext password must never appear in command output");
    assert.equal(JSON.stringify(applied).includes("+201012345678"), false, "unmasked phone must never appear in command output");

    // Verify 0600 file permissions and content
    assert.equal(statSync(applied.credentialFile).mode & 0o777, 0o600);
    const savedBundle = JSON.parse(readFileSync(applied.credentialFile, "utf8"));
    assert.equal(savedBundle.students[0].password, issuedPassword);
    assert.deepEqual(savedBundle.students[0].academies, ["edra-v9-code", "edra-v9-math"]);
    assert.equal(savedBundle.externalDeliverySuppressed, true);

    // Verify sealed ciphertext decrypts under owning primary run AAD (so Developer mode & dev:agent work across both academies!)
    const sealSql = sqlLog.find((s) => s.includes("update edra_private.dev_accounts"));
    assert.ok(sealSql.includes("insert into edra_private.dev_student_login_windows"), "reissue must open a dev_student_login_windows grant");
    const cipherMatch = /v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.exec(sealSql);
    assert.ok(cipherMatch, "sealed v1 ciphertext expected");
    assert.equal(
      decryptSecret(KEY, cipherMatch[0], { purpose: "account-password", projectRef: PROJECT, runId: RUN_PRIMARY, userId: KARIM_USER }),
      issuedPassword,
    );

    // List local bundles (redacted only)
    const listed = listLocalCredentialBundles({ env });
    assert.equal(listed.bundles.length, 1);
    assert.equal(JSON.stringify(listed).includes(issuedPassword), false);

    // 3. Revoke rotates to a new unexported password and deletes the local file
    const revoked = await revokeStudentCredentials({
      runSql, admin, target, key: KEY, slug: "edra-v9-math", persona: "shared:karim",
      credentialFile: applied.credentialFile, apply: true, env,
      passwordGenerator: () => "rotated-unexported-secret-v9",
    });
    assert.equal(revoked.applied, true);
    assert.equal(revoked.rotatedCount, 1);
    assert.equal(revoked.deletedLocalFile, true);
    assert.equal(JSON.stringify(revoked).includes("rotated-unexported-secret-v9"), false);
    assert.equal(listLocalCredentialBundles({ env }).bundles.length, 0);
    const revokeSql = sqlLog.filter((s) => s.includes("update edra_private.dev_accounts")).at(-1);
    assert.ok(revokeSql.includes("delete from edra_private.dev_student_login_windows"), "revoke must remove the dev_student_login_windows grant");
  });
});

describe("Academy slug rename read-only assessment (edra-dev-aa0f29a1 -> code4beginners)", () => {
  it("validates slug rules and reports the immutability trigger / missing RPC gap without writing", async () => {
    assert.equal(validateAcademySlug("code4beginners").valid, true);
    assert.equal(validateAcademySlug("edra-dev-aa0f29a1").valid, true);
    assert.equal(validateAcademySlug("app").valid, false);
    assert.equal(validateAcademySlug("Bad_Slug").valid, false);

    const offline = await assessAcademySlugRename({ fromSlug: "edra-dev-aa0f29a1", toSlug: "code4beginners" });
    assert.equal(offline.formatValid, true);
    assert.equal(offline.reserved, false);
    assert.equal(offline.safeToDirectWrite, false);
    assert.equal(offline.canExecute, false);
    assert.ok(offline.blockers.some((b) => b.includes("academies_slug_immutable")));

    // Simulated live read-only preflight
    const live = await assessAcademySlugRename({
      fromSlug: "edra-dev-aa0f29a1",
      toSlug: "code4beginners",
      projectRef: "fgbcjlibwgxylfwmocgx",
      runSql: async () => [{
        result: {
          source_academy: { id: "11111111-1111-4111-8111-111111111111", slug: "edra-dev-aa0f29a1", name: "Legacy" },
          source_run: { id: "22222222-2222-4222-8222-222222222222", state: "ready", project_ref: "fgbcjlibwgxylfwmocgx", recipe_version: "edra-dev-v1", locked: false },
          target_taken: false,
          active_preview_controls: 0,
          active_agent_sessions: 0,
          immutability_trigger_present: true,
          supported_rename_rpc_present: false,
        },
      }],
    });
    assert.equal(live.supportedOperationExists, false);
    assert.equal(live.canExecute, false);
    assert.ok(live.blockers.some((b) => b.includes("academies_slug_immutable")));
  });
});

describe("V9 CLI end-to-end (empty environment, offline deterministic)", () => {
  const runV9 = (args) => spawnSync(process.execPath, [V9_CLI, ...args], { env: {}, encoding: "utf8" });
  const runAcademy = (args) => spawnSync(process.execPath, [DEV_ACADEMY_CLI, ...args], { env: {}, encoding: "utf8" });

  it("supports validate, preview, generate-text --offline, apply --offline-plan, rename-slug, and dev:academy dry-run --recipe edra-dev-v9", () => {
    const val = runV9(["validate", "--reference-date", "2027-01-01"]);
    assert.equal(val.status, 0, val.stderr);
    const valJson = JSON.parse(val.stdout);
    assert.equal(valJson.valid, true);
    assert.equal(valJson.horizon.referenceDate, "2027-01-01");

    const prev = runV9(["preview", "--reference-date", "2027-01-01"]);
    assert.equal(prev.status, 0, prev.stderr);
    const prevJson = JSON.parse(prev.stdout);
    assert.equal(prevJson.sharedStudents.length, 1);
    assert.equal(prevJson.sharedStudents[0].distinctRecordIds, true);

    const outFile = join(HERE, "out", "test-v9-offline-text.json");
    const genOffline = runV9(["generate-text", "--offline", "--reference-date", "2027-01-01", "--out", outFile]);
    assert.equal(genOffline.status, 0, genOffline.stderr);
    const genJson = JSON.parse(genOffline.stdout);
    assert.equal(genJson.mode, "offline");
    assert.equal(genJson.databaseWritten, false);

    // Explicit model generation without API key fails clearly with exit code 1 (pass empty --env so web/.env.local is not loaded).
    const emptyEnvDir = mkdtempSync(join(tmpdir(), "v9-empty-env-"));
    const emptyEnvFile = join(emptyEnvDir, "empty.env");
    writeFileSync(emptyEnvFile, "");
    const genNoKey = runV9(["generate-text", "--reference-date", "2027-01-01", "--env", emptyEnvFile, "--out", outFile]);
    assert.equal(genNoKey.status, 1);
    assert.match(genNoKey.stderr, /GOOGLE_GENERATIVE_AI_API_KEY is required/);

    // Validate generated offline text file
    const valWithText = runV9(["validate", "--text", outFile, "--reference-date", "2027-01-01"]);
    assert.equal(valWithText.status, 0, valWithText.stderr);

    // Offline apply plan
    const plan = runV9(["apply", "--offline-plan", "--reference-date", "2027-01-01"]);
    assert.equal(plan.status, 0, plan.stderr);
    assert.equal(JSON.parse(plan.stdout).applied, false);

    // Slug rename read-only assessment reports blocker cleanly
    const slug = runV9(["rename-slug", "--from", "edra-dev-aa0f29a1", "--to", "code4beginners", "--dry-run"]);
    assert.equal(slug.status, 1);
    assert.equal(JSON.parse(slug.stdout).readOnly, true);

    // dev:academy dry-run --recipe edra-dev-v9
    const dry = runAcademy(["dry-run", "--recipe", V9_RECIPE_VERSION, "--reference-date", "2027-01-01"]);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /Recipe edra-dev-v9 /);
    assert.match(dry.stdout, /V9 fixture edra-v9-default \| horizon 2027-01-01/);
    assert.match(dry.stdout, /Validation: passed \(0 errors\)/);
  });

  it("rejects --out outside scripts/dev-academy/out/ and malformed fixture JSON", () => {
    const badOut = runV9(["generate-text", "--offline", "--out", "/tmp/outside.json"]);
    assert.equal(badOut.status, 2);

    const tmp = mkdtempSync(join(tmpdir(), "v9-bad-"));
    const badPath = join(tmp, "bad.json");
    writeFileSync(badPath, "{not valid json");
    const badFixture = runV9(["validate", "--fixture", badPath]);
    assert.equal(badFixture.status, 2);
  });
});
