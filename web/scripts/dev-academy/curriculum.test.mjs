import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cairoToUtcMs } from "./time.mjs";
import { scenarioHash } from "./registry.mjs";
import { buildScenario, validateScenario } from "./scenario.mjs";

const inputs = { recipeVersion: "edra-dev-v8", referenceDate: "2026-11-27" };
const scenario = buildScenario(inputs);
const lib = scenario.library;
const placement = new Map(scenario.placements.map((p) => [p.studentId, p]));
const units = new Map(lib.units.map((u) => [u.id, u]));
const ms = (v) => Date.parse(v);
const people = (s) => [...s.staff, ...s.students].map((p) => [p.accountKey, p.displayName, p.phone, p.parentPhone ?? null].join("|"));

describe("edra-dev-v8 recipe", () => {
  it("is valid, deterministic and pinned", () => {
    assert.deepEqual(validateScenario(scenario).errors, []);
    assert.equal(scenarioHash(buildScenario(inputs)), scenarioHash(scenario));
    assert.equal(scenarioHash(scenario), "00bcd82c4d990c425c26f7630839cf49e2b2f58f5f69ffa83c5548ead48fb50f");
  });

  it("leaves every earlier recipe byte for byte unchanged", () => {
    const pinned = {
      "edra-dev-v5": "25512659e83955fb7a59a8fc458ffbc95e59efbad64fa61b7e463e1f17c28d04",
      "edra-dev-v6": "c320b17c86be04cfba73aff12509959db9d312dab8455fc7b6a0151ab12bfbd5",
      "edra-dev-v7": "cd3507fd28e5881c5479b0b4a256010e0d26fbe0621cafc782a0a07fdb2e1c82",
    };
    for (const [recipeVersion, hash] of Object.entries(pinned)) {
      assert.equal(scenarioHash(buildScenario({ recipeVersion, referenceDate: "2026-11-27" })), hash, recipeVersion);
    }
  });

  it("keeps the people of an earlier recipe as its identity basis", () => {
    for (const identity of ["edra-dev-v5", "edra-dev-v6", "edra-dev-v7"]) {
      const base = buildScenario({ recipeVersion: identity, referenceDate: "2026-11-27" });
      const refreshed = buildScenario({ ...inputs, referenceDate: "2026-12-07", identity });
      assert.deepEqual(people(refreshed), people(base), identity);
      assert.equal(refreshed.config.identityRecipe, identity);
      assert.deepEqual(validateScenario(refreshed).errors, []);
    }
    assert.throws(() => buildScenario({ ...inputs, identity: "edra-dev-v3" }), /identity basis/);
    assert.throws(() => buildScenario({ recipeVersion: "edra-dev-v7", identity: "edra-dev-v7" }), /identity basis/);
  });

  it("builds a sectioned curriculum whose lessons are published before every session that teaches them", () => {
    assert.ok(lib.sections.some((s) => s.requireOrder) && lib.sections.some((s) => !s.requireOrder));
    const taught = new Map(scenario.sessionContent.map((c) => [c.sessionId, c.lessonIds]));
    for (const session of scenario.sessions) {
      const lessons = taught.get(session.id);
      assert.ok(lessons?.length, `${session.key} records a taught lesson`);
      for (const id of lessons) assert.ok(ms(units.get(id).publishedAt) < ms(session.startsAt), `${session.key} teaches a published lesson`);
    }
    for (const state of ["published", "published_edited", "review", "draft", "archived"]) assert.ok(lib.units.some((u) => u.state === state), state);
    const revision = lib.units.filter((u) => u.type === "revision");
    assert.ok(revision.length && revision.every((u) => u.optionalReview && u.items.filter((i) => i.kind === "explanation").length === 2));
    assert.ok(revision.some((u) => u.items.some((i) => i.assessmentKind === "exam")), "a revision lesson carries a cumulative exam");
  });

  it("sets mostly level-wide assignments attached to the week's lesson, with a few group projects", () => {
    const level = scenario.assignments.filter((a) => a.audience === "level");
    const group = scenario.assignments.filter((a) => a.audience !== "level");
    assert.ok(level.length >= 2 * group.length && group.length > 0);
    const attached = new Set(lib.units.flatMap((u) => u.items.filter((i) => i.assessmentKind === "assignment").map((i) => i.assessmentId)));
    assert.ok(level.every((a) => attached.has(a.id)) && group.every((a) => !attached.has(a.id)));
    const online = scenario.assignmentResults.filter((r) => placement.get(r.studentId).mode === "online-only");
    assert.ok(online.length && online.every((r) => level.some((a) => a.id === r.assignmentId)));
  });

  it("records replacement attendance only for real recoveries of the same taught lesson", () => {
    assert.ok(scenario.replacements.length > 20);
    const items = new Map(scenario.attendancePublications.flatMap((p) => p.items.map((i) => [`${p.sessionId}:${i.studentId}`, i.status])));
    const taught = new Map(scenario.sessionContent.map((c) => [c.sessionId, c.lessonIds]));
    for (const r of scenario.replacements) {
      assert.equal(items.get(`${r.originalSessionId}:${r.studentId}`), "absent");
      assert.ok(["present", "late"].includes(items.get(`${r.replacementSessionId}:${r.studentId}`)));
      for (const id of r.lessonIds) assert.ok(taught.get(r.originalSessionId).includes(id) && taught.get(r.replacementSessionId).includes(id));
    }
    assert.equal(scenario.roster.filter((r) => r.origin === "unexpected").length, scenario.replacements.length);
  });

  it("paces online students mostly close behind, many a few lessons behind and one or two far behind", () => {
    const finished = new Set(lib.finishes.map((f) => `${f.studentId}:${f.unitId}`));
    const backlog = scenario.students.filter((s) => placement.get(s.id).mode === "online-only" && ms(placement.get(s.id).enrolledAt) === ms(scenario.config.academicYear.startsAt))
      .map((s) => lib.units.filter((u) => u.levelKey === placement.get(s.id).levelKey && !u.optionalReview && u.publishedAt && !finished.has(`${s.id}:${u.id}`)).length);
    const share = (test) => backlog.filter(test).length / backlog.length;
    assert.ok(share((n) => n <= 1) > 0.4, "most are close behind");
    assert.ok(share((n) => n >= 2 && n <= 3) > 0.2, "many are a few lessons behind");
    const far = backlog.filter((n) => n >= 4).length;
    assert.ok(far >= 1 && far <= 3, `one or two far behind, got ${far}`);
  });

  it("keeps learning activity inside access, after enrollment and first finishes after first opens", () => {
    const refMs = cairoToUtcMs(scenario.config.referenceDate, "00:00");
    for (const o of lib.opens) {
      assert.ok(ms(o.createdAt) >= ms(placement.get(o.studentId).enrolledAt) && ms(o.createdAt) < refMs);
    }
    const kinds = new Set(lib.grants.map((g) => g.kind));
    assert.ok(kinds.has("attendance") && kinds.has("staff"));
    assert.ok(lib.grants.some((g) => g.revokedAt), "a revocation");
    assert.ok(lib.grants.some((g) => ms(g.expiresAt) < refMs && !lib.progress.some((p) => p.studentId === g.studentId && p.unitId === g.unitId)), "an expiry without watching");
    const opens = new Map();
    for (const o of lib.opens) opens.set(`${o.studentId}:${o.unitId}`, [...(opens.get(`${o.studentId}:${o.unitId}`) ?? []), ms(o.createdAt)]);
    for (const f of lib.finishes) assert.ok(Math.min(...opens.get(`${f.studentId}:${f.unitId}`)) < ms(f.finishedAt));
    assert.ok([...opens.entries()].some(([k, times]) => lib.finishes.some((f) => `${f.studentId}:${f.unitId}` === k && Math.max(...times) > ms(f.finishedAt))), "a replay after the first finish");
    assert.ok(lib.progress.some((p) => !lib.finishes.some((f) => f.studentId === p.studentId && f.unitId === p.unitId)), "partial viewing");
    assert.ok(lib.outcomes.every((o) => o.outcome === "granted" || o.outcome === "preserved"));
  });

  it("names an on-pace online, a far-behind online and an in-person replacement example", () => {
    assert.deepEqual(scenario.examples.map((e) => e.role), ["online-on-pace", "online-far-behind", "in-person-replacement"]);
    const [steady, behind, inPerson] = scenario.examples;
    assert.ok(steady.backlog <= 1 && steady.watched > 5);
    assert.ok(behind.backlog >= 4 && behind.watched > 0);
    assert.ok(inPerson.mode === "in-person" && inPerson.replacements.length > 0);
  });

  it("rejects an invented recovery and playback without access", () => {
    const broken = structuredClone(scenario);
    const r = broken.replacements[0];
    const original = broken.attendancePublications.find((p) => p.sessionId === r.originalSessionId).items.find((i) => i.studentId === r.studentId);
    original.status = "present";
    assert.ok(validateScenario(broken).errors.some((e) => e.includes("not a finalized expected mandatory absence")));
    const noAccess = structuredClone(scenario);
    const open = noAccess.library.opens[0];
    noAccess.library.grants = noAccess.library.grants.filter((g) => !(g.studentId === open.studentId && g.unitId === open.unitId));
    assert.ok(validateScenario(noAccess).errors.some((e) => e.includes("has no active access")));
  });
});
