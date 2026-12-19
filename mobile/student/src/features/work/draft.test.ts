import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { ApiError } from "../../api/client.ts";
import type { Command, Editor } from "../../api/work.ts";
import { AccountScope } from "../../core/scope.ts";
import { PreviewWork } from "../../dev/previewWork.ts";
import { Draft, Reported } from "./draft.ts";

const academyId = "00000000-0000-4000-8000-000000000123";
async function setup(t: TestContext, index = 1) {
  const service = new PreviewWork();
  const scope = new AccountScope("student");
  const list = await service.list({ academyId, scope, signal: new AbortController().signal });
  const draft = new Draft(service, { academyId, scope, assignmentId: list.assignments[index]!.id });
  t.after(() => draft.dispose());
  await draft.load();
  await draft.claim();
  const original = service.command.bind(service);
  return { draft, service, original };
}
function fail(code: string, reason: string | null, status = 409) {
  return new ApiError("rejected", {
    failure: { status, code, requestId: null, details: reason ? { reason } : null, retryAfter: null, message: reason ?? code },
  });
}
const network = () => new ApiError("network", { outcomeUnknown: true });

test("a stale editor keeps local answers read-only until an explicit takeover rebases them", async (t) => {
  const { draft, service, original } = await setup(t);
  const [a, b] = draft.doc!.parts[0]!.questions.filter((q) => !q.excluded);
  const before = draft.doc!;
  const log: Command[] = [];
  service.command = async (c, cmd) => {
    log.push(cmd);
    if (cmd.operation === "save" || cmd.operation === "renew") throw fail("ASSIGNMENT_REFUSED", "editor_stale");
    return original(c, cmd);
  };
  draft.edit(a!.id, a!.choices[0]!.id);
  draft.edit(b!.id, b!.choices[0]!.id);
  assert.equal(await draft.flush(), false);
  assert.ok(draft.stale && draft.locked && !draft.editable && draft.doc);
  assert.equal(draft.view?.answers[a!.id], a!.choices[0]!.id);
  draft.edit(a!.id, null);
  assert.equal(draft.local[a!.id], a!.choices[0]!.id);
  // The other device saved a different answer for `b` meanwhile.
  service.command = async (c, cmd) => {
    log.push(cmd);
    if (cmd.operation === "claim") {
      assert.equal(cmd.transfer, true);
      return { ...before, generation: 2, version: 4, answers: { [b!.id]: b!.choices[1]!.id } };
    }
    return original(c, cmd);
  };
  const saves = log.filter((c) => c.operation === "save").length;
  await draft.takeover();
  assert.ok(!draft.stale && !draft.locked);
  assert.equal(draft.doc!.generation, 2);
  assert.deepEqual(draft.conflicts, [b!.id]);
  assert.equal(log.filter((c) => c.operation === "save").length, saves);
  draft.resolve(true);
  assert.ok(await draft.flush());
  const save = log.findLast((c) => c.operation === "save");
  assert.ok(save && save.operation === "save");
  assert.equal(save.generation, 2);
  assert.equal(save.version, 4);
  assert.deepEqual(save.answers, { [a!.id]: a!.choices[0]!.id, [b!.id]: b!.choices[0]!.id });
});

test("takeover of a different record drops local answers instead of crossing records", async (t) => {
  const { draft, service, original } = await setup(t);
  const q = draft.doc!.parts[0]!.questions[0]!;
  const before = draft.doc!;
  service.command = async (c, cmd) => {
    if (cmd.operation === "save") throw fail("ASSIGNMENT_REFUSED", "editor_stale");
    if (cmd.operation === "claim") return { ...before, recordId: "00000000-0000-4000-8000-000000000999", generation: 1 };
    return original(c, cmd);
  };
  draft.edit(q.id, q.choices[0]!.id);
  await draft.flush();
  assert.ok(draft.stale && draft.dirty);
  await draft.takeover();
  assert.ok(!draft.dirty && !draft.conflicts.length && draft.editable);
});

test("a stale editor recovers a receipt from trusted status", async (t) => {
  const { draft, service } = await setup(t);
  service.command = async () => {
    throw fail("ASSIGNMENT_REFUSED", "editor_stale");
  };
  const detail = await service.detail(draft.call);
  service.detail = async () => ({ ...detail, canEdit: false, receipt: { submittedAt: new Date().toISOString(), late: false } });
  await draft.renew();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(draft.detail?.receipt);
  assert.ok(!draft.doc && !draft.stale && !draft.dirty);
});

test("a key conflict on submit rereads the receipt instead of resubmitting", async (t) => {
  const { draft, service, original } = await setup(t, 0);
  const log: Command[] = [];
  service.command = async (c, cmd) => {
    log.push(cmd);
    if (cmd.operation === "submit") throw fail("IDEMPOTENCY_CONFLICT", null);
    return original(c, cmd);
  };
  const detail = await service.detail(draft.call);
  service.detail = async () => ({ ...detail, canEdit: false, receipt: { submittedAt: new Date().toISOString(), late: true } });
  const q = draft.doc!.parts.flatMap((p) => p.questions)[0]!;
  draft.edit(q.id, q.choices[0]!.id);
  await draft.submit();
  assert.ok(draft.detail?.receipt?.late);
  assert.ok(!draft.doc && !draft.submission);
  assert.equal(log.filter((c) => c.operation === "submit").length, 1);
});

test("an excluded question refreshes the document, drops its local answer and saves the rest with a new key", async (t) => {
  const { draft, service, original } = await setup(t);
  const [a, b] = draft.doc!.parts[0]!.questions.filter((q) => !q.excluded);
  const log: Command[] = [];
  let excluded = false;
  service.command = async (c, cmd) => {
    log.push(cmd);
    if (cmd.operation === "save" && !excluded) {
      excluded = true;
      throw fail("ASSIGNMENT_REFUSED", "question_excluded");
    }
    const r = await original(c, cmd);
    if (cmd.operation !== "read" || !excluded) return r;
    const d = r as Editor;
    return { ...d, parts: d.parts.map((p) => ({ ...p, questions: p.questions.map((q) => (q.id === b!.id ? { ...q, excluded: true } : q)) })) };
  };
  draft.edit(a!.id, a!.choices[0]!.id);
  draft.edit(b!.id, b!.choices[0]!.id);
  assert.ok(await draft.flush());
  const saves = log.filter((c) => c.operation === "save");
  assert.equal(saves.length, 2);
  assert.notEqual((saves[0] as { key: string }).key, (saves[1] as { key: string }).key);
  assert.deepEqual((saves[1] as { answers: object }).answers, { [a!.id]: a!.choices[0]!.id });
  assert.ok(!draft.dirty && !draft.locked);
});

test("losing the editor clears an open conflict", async (t) => {
  const { draft, service } = await setup(t);
  const d = draft.doc!,
    q = d.parts[0]!.questions[0]!;
  service.command = async (_, cmd) => {
    if (cmd.operation === "read") return { ...d, version: 1, answers: { [q.id]: q.choices[1]!.id } };
    if (cmd.operation === "renew") throw fail("ASSIGNMENT_REFUSED", "editor_stale");
    throw fail("ASSIGNMENT_REFUSED", "draft_conflict");
  };
  draft.edit(q.id, q.choices[0]!.id);
  await draft.flush();
  assert.deepEqual(draft.conflicts, [q.id]);
  await draft.renew();
  assert.deepEqual(draft.conflicts, []);
  assert.ok(draft.stale && draft.local[q.id]);
});

test("the lease renews during conflicts and unconfirmed submissions, and a recovered renew clears its error", async (t) => {
  const { draft, service, original } = await setup(t, 0);
  const d = draft.doc!,
    q = d.parts[0]!.questions[0]!;
  const log: Command[] = [];
  let down = true;
  service.command = async (c, cmd) => {
    log.push(cmd);
    if (cmd.operation === "renew" && down) throw network();
    if (cmd.operation === "submit") throw network();
    return original(c, cmd);
  };
  await draft.renew();
  assert.equal(draft.error, "Couldn’t connect. Try again.");
  down = false;
  await draft.renew();
  assert.equal(draft.error, "");
  draft.edit(q.id, q.choices[0]!.id);
  await draft.submit();
  assert.ok(draft.submission && !draft.editable);
  const renewals = log.filter((c) => c.operation === "renew").length;
  await draft.renew();
  assert.equal(log.filter((c) => c.operation === "renew").length, renewals + 1);
  // An unresolved submission blocks later saves; its retry replays the original body.
  const saves = log.filter((c) => c.operation === "save").length;
  assert.equal(await draft.flush(), true);
  assert.equal(log.filter((c) => c.operation === "save").length, saves);
  await draft.submit();
  const submits = log.filter((c) => c.operation === "submit");
  assert.equal(submits.length, 2);
  assert.deepEqual(submits[0], submits[1]);
});

test("accepted scans count retried scan attaches only, never a picked file with the same name", async (t) => {
  const { draft, service, original } = await setup(t, 2);
  const p = draft.doc!.parts[0]!;
  let finishes = 0;
  service.upload = async () => {
    throw Error("dropped");
  };
  service.command = async (c, cmd) => {
    if (cmd.operation === "finish" && finishes++ === 0) throw network();
    return original(c, cmd);
  };
  const scan = { name: "Written work.pdf", size: 6, mime: "application/pdf", uri: "file:///scan.pdf" };
  await assert.rejects(draft.attach(p, scan, "scan"), Reported);
  assert.deepEqual(draft.acceptedScans, {});
  assert.ok(draft.canRetry);
  assert.ok(await draft.retry());
  assert.deepEqual(draft.acceptedScans, { [p.id]: 1 });
  await draft.attach(p, { ...scan, uri: "file:///picked.pdf" });
  await draft.attach(p, { ...scan, name: "photo.jpg", mime: "image/jpeg" });
  assert.deepEqual(draft.acceptedScans, { [p.id]: 1 });
  await draft.attach(p, scan, "scan");
  assert.deepEqual(draft.acceptedScans, { [p.id]: 2 });
});

async function conflicted(t: TestContext) {
  const { draft, service, original } = await setup(t);
  const d = draft.doc!,
    q = d.parts[0]!.questions[0]!;
  const server = { ...d, version: 1, answers: { [q.id]: q.choices[1]!.id } };
  const log: Command[] = [];
  let stale = false;
  service.command = async (c, cmd) => {
    log.push(cmd);
    if (cmd.operation === "claim") return stale ? { ...server, generation: server.generation + 1 } : original(c, cmd);
    if (stale) throw fail("ASSIGNMENT_REFUSED", "editor_stale");
    if (cmd.operation === "read") return server;
    throw fail("ASSIGNMENT_REFUSED", "draft_conflict");
  };
  draft.edit(q.id, q.choices[0]!.id);
  await draft.flush();
  assert.deepEqual(draft.conflicts, [q.id]);
  return { draft, q, log, server, loseEditor: () => (stale = true), keepEditor: () => (stale = false) };
}
const saves = (log: Command[]) => log.filter((c) => c.operation === "save").length;

test("an unresolved conflict survives a lost editor and is asked again after a same-record takeover", async (t) => {
  const { draft, q, log, loseEditor, keepEditor } = await conflicted(t);
  loseEditor();
  await draft.renew();
  assert.ok(draft.stale && !draft.conflicts.length && draft.local[q.id]);
  const before = saves(log);
  await draft.takeover();
  // The server answer did not change again, yet the local answer must not overwrite it silently.
  assert.deepEqual(draft.conflicts, [q.id]);
  assert.ok(!draft.editable);
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(saves(log), before);
  // Losing the editor again before choosing still keeps the question unsettled.
  await draft.renew();
  assert.ok(draft.stale && !draft.conflicts.length);
  await draft.takeover();
  assert.deepEqual(draft.conflicts, [q.id]);
  keepEditor();
  draft.resolve(false);
  assert.equal(draft.view?.answers[q.id], q.choices[1]!.id);
  assert.ok(!draft.dirty);
  assert.equal(saves(log), before);
});

test("a settled conflict is not asked again after takeover", async (t) => {
  const { draft, q, log, server, loseEditor } = await conflicted(t);
  draft.resolve(true);
  await new Promise((r) => setTimeout(r, 0));
  loseEditor();
  await draft.flush();
  assert.ok(draft.stale && draft.local[q.id]);
  const before = saves(log);
  await draft.takeover();
  assert.deepEqual(draft.conflicts, []);
  assert.equal(draft.doc?.version, server.version);
  assert.ok(draft.dirty && saves(log) === before);
});

test("unresolved conflicts are forgotten on a different record or a receipt", async (t) => {
  for (const ending of ["record", "receipt"]) {
    const { draft, q, server, loseEditor } = await conflicted(t);
    const service = draft.service as PreviewWork;
    if (ending === "record") {
      const command = service.command;
      service.command = async (c, cmd) =>
        cmd.operation === "claim" ? { ...server, recordId: "00000000-0000-4000-8000-000000000999" } : command(c, cmd);
    } else {
      const detail = await service.detail(draft.call);
      service.detail = async () => ({ ...detail, canEdit: false, receipt: { submittedAt: new Date().toISOString(), late: false } });
    }
    loseEditor();
    await draft.renew();
    await new Promise((r) => setTimeout(r, 0));
    if (ending === "receipt") {
      assert.ok(draft.detail?.receipt && !draft.doc && !draft.dirty);
      continue;
    }
    await draft.takeover();
    assert.deepEqual(draft.conflicts, []);
    assert.ok(!draft.dirty && !(q.id in draft.local));
  }
});

test("a failed save keeps its specific message when a change or attach waits on it", async (t) => {
  const { draft, service, original } = await setup(t, 2);
  const p = draft.doc!.parts[0]!;
  await draft.switchMode(p.id, "text", false);
  service.command = async (c, cmd) => {
    if (cmd.operation === "save") throw fail("ASSIGNMENT_REFUSED", "text_too_long");
    return original(c, cmd);
  };
  draft.edit(p.questions[0]!.id, "An essay");
  assert.equal(await draft.switchMode(p.id, "files", true), false);
  assert.equal(draft.error, "text_too_long");
  assert.ok(!draft.canRetry);
});

test("a retried mode switch counts as a mode change", async (t) => {
  const { draft, service, original } = await setup(t, 2);
  const p = draft.doc!.parts[0]!;
  let first = true;
  service.command = async (c, cmd) => {
    if (cmd.operation === "mode" && first) {
      first = false;
      throw network();
    }
    return original(c, cmd);
  };
  assert.equal(await draft.switchMode(p.id, "text", false), false);
  assert.deepEqual(draft.modeChanges, {});
  assert.ok(await draft.retry());
  assert.deepEqual(draft.modeChanges, { [p.id]: 1 });
});
