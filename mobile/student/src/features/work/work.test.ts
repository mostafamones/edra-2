import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { ApiError } from "../../api/client.ts";
import { decodeDetail, decodeEditor, decodeWork, type Command, type WorkService, type Reply } from "../../api/work.ts";
import { AccountScope } from "../../core/scope.ts";
import { PreviewWork, previewEditor } from "../../dev/previewWork.ts";
import { Draft } from "./draft.ts";
import { allWork, mode, partProgress, review, sorted, tally, workRows, workStamp } from "./work.ts";

test("Work timestamps use Cairo calendar days and switch to day/month a week away", () => {
  const deadline = "2026-12-17T15:43:00Z";
  assert.equal(workStamp(deadline, Date.parse("2026-12-16T12:00:00Z")), "Thu 5:43pm");
  assert.equal(workStamp(deadline, Date.parse("2026-12-10T21:59:00Z")), "17/12");
  assert.equal(workStamp(deadline, Date.parse("2026-12-10T22:00:00Z")), "Thu 5:43pm");
  assert.equal(workStamp("2026-12-16T22:00:00Z", Date.parse(deadline)), "Thu 12:00am");
});

const scope = () => new AccountScope("student");
const academyId = "00000000-0000-4000-8000-000000000123";
async function setup(t: TestContext, index = 0) {
  const service = new PreviewWork();
  const list = await service.list({ academyId, scope: scope(), signal: new AbortController().signal });
  const draft = new Draft(service, { academyId, scope: scope(), assignmentId: list.assignments[index]!.id });
  t.after(() => draft.dispose());
  await draft.load();
  await draft.claim();
  return { draft, service };
}
function refused(reason: string, status = 409) {
  return new ApiError("rejected", {
    failure: { status, code: "ASSIGNMENT_REFUSED", requestId: null, details: { reason }, retryAfter: null, message: reason },
  });
}
test("three 30-question sheets preserve numbers, clear answers and omit private extras", () => {
  const doc = previewEditor(true);
  const d = decodeEditor({ ...doc, staffOnly: true });
  assert.equal("staffOnly" in d, false);
  assert.equal(d.parts.length, 3);
  assert.equal(d.parts[2]?.questions[29]?.number, 90);
  assert.equal(review(d).missing.length, 90);
  assert.throws(() => decodeEditor({ ...doc, parts: [...doc.parts, doc.parts[0]] }));
  assert.throws(() => decodeEditor({ ...doc, answers: { [doc.parts[0]!.questions[0]!.id]: "unknown" } }));
});
test("work reads page through both lists, guard identity, filter and sort", async () => {
  const p = new PreviewWork();
  const page = await p.list({ academyId, scope: scope(), signal: new AbortController().signal });
  const service: WorkService = {
    key: () => p.key(),
    detail: (c) => p.detail(c),
    command: (c, cmd) => p.command(c, cmd),
    images: () => p.images(),
    upload: () => p.upload(),
    list: async (_, n) => ({ ...page, assignments: n === 1 ? page.assignments.slice(0, 2) : page.assignments.slice(2), hasMore: n === 1 }),
  };
  const call = { scope: scope(), signal: new AbortController().signal, academyId };
  const r = await allWork(service, call);
  assert.equal(r.assignments.length, 5);
  assert.equal(r.exams.length, 1);
  const rows = workRows({ id: academyId, name: "Academy" }, r, Date.now());
  assert.equal(sorted(rows, false, "All types")[0]?.group, "Overdue");
  assert.equal(sorted(rows, true, "Assignment").length, 1);
  assert.equal(sorted(rows, false, "Exam").length, 1);
  assert.throws(() => decodeDetail(page.assignments[0], "wrong"));
  assert.equal(decodeWork({ ...page, exams: page.exams.map((x) => ({ ...x, examId: x.id })) }).assignments.length, 5);
  call.scope.end();
  await assert.rejects(allWork(service, call));
});
test("claim requires explicit takeover", async (t) => {
  const { draft } = await setup(t, 3);
  assert.ok(draft.busy);
  assert.ok(!draft.doc);
  await draft.claim(true);
  assert.ok(draft.editable);
});
test("late saves cannot erase later edits and only one save runs", async (t) => {
  const { draft, service } = await setup(t);
  const q = draft.doc!.parts[0]!.questions[0]!;
  const original = service.command.bind(service),
    log: Command[] = [];
  let release!: () => void;
  const pause = new Promise<void>((r) => (release = r));
  service.command = async (c, cmd) => {
    log.push(cmd);
    await pause;
    return original(c, cmd);
  };
  draft.edit(q.id, q.choices[0]!.id);
  const first = draft.flush();
  draft.edit(q.id, null);
  assert.equal(draft.flush(), first);
  assert.equal(log.length, 1);
  release();
  assert.ok(await first);
  assert.equal(draft.doc!.answers[q.id], null);
  assert.equal(log.length, 2);
  assert.equal(draft.doc?.version, 2);
});
test("unknown save replays unchanged before new answers", async (t) => {
  const { draft, service } = await setup(t);
  const q = draft.doc!.parts[0]!.questions[0]!;
  const original = service.command.bind(service),
    log: Command[] = [];
  service.command = async (c, cmd) => {
    log.push(cmd);
    if (log.length === 1) throw Error();
    return original(c, cmd);
  };
  draft.edit(q.id, q.choices[0]!.id);
  assert.equal(await draft.flush(), false);
  draft.edit(q.id, q.choices[1]!.id);
  assert.ok(await draft.flush());
  assert.deepEqual(log[0], log[1]);
  assert.equal(log.length, 3);
  assert.ok(!draft.dirty);
});
test("conflict waits for an explicit choice", async (t) => {
  const { draft, service } = await setup(t);
  const d = draft.doc!,
    q = d.parts[0]!.questions[0]!;
  service.command = async (_, cmd) => {
    if (cmd.operation === "read") return { ...d, version: 1, answers: { [q.id]: q.choices[1]!.id } };
    throw refused("draft_conflict");
  };
  draft.edit(q.id, q.choices[0]!.id);
  assert.equal(await draft.flush(), false);
  assert.equal(draft.editable, false);
  assert.deepEqual(draft.conflicts, [q.id]);
  draft.resolve(false);
  assert.equal(draft.view?.answers[q.id], q.choices[1]!.id);
  assert.ok(!draft.dirty);
});
test("a stale generation stops writes and a 403 clears the document", async (t) => {
  for (const status of [409, 403]) {
    const { draft, service } = await setup(t);
    service.command = async () => {
      throw refused("editor_stale", status);
    };
    await draft.renew();
    assert.equal(draft.editable, false);
    assert.equal(!!draft.doc, status === 409);
  }
});
test("sign-out discards an in-flight answer and stops the editor", async (t) => {
  const { draft, service } = await setup(t);
  let reply!: (v: Reply) => void;
  service.command = () => new Promise((r) => (reply = r));
  const q = draft.doc!.parts[0]!.questions[0]!;
  draft.edit(q.id, null);
  const sent = draft.flush();
  draft.call.scope.end();
  reply({ version: 1 });
  assert.equal(await sent, false);
  assert.ok(!draft.doc && !draft.dirty && !draft.active);
});
test("a written part requires a file or nonblank text, and a lost receipt is recovered by one read without resubmitting", async (t) => {
  const { draft, service } = await setup(t, 2);
  const log: string[] = [];
  const command = service.command.bind(service),
    detail = service.detail.bind(service);
  service.command = (c, cmd) => (log.push(cmd.operation), command(c, cmd));
  service.detail = (c) => (log.push("detail"), detail(c));
  const p = draft.doc!.parts[0]!;
  assert.equal(mode(p), "files");
  assert.equal(await draft.submit(), false);
  await draft.switchMode(p.id, "text", false);
  draft.edit(p.questions[0]!.id, "   ");
  assert.equal(await draft.submit(), false);
  draft.edit(p.questions[0]!.id, "An essay");
  log.length = 0;
  assert.equal(await draft.submit(), true);
  assert.deepEqual(log, ["save", "submit", "detail"]);
  assert.ok(draft.detail?.receipt);
  assert.ok(!draft.doc && !draft.submission && !draft.error);
});
test("an unconfirmed submission stays locked with its key when the trusted read fails or has no receipt", async (t) => {
  for (const reading of ["fails", "no receipt"]) {
    const { draft, service } = await setup(t);
    const log: Command[] = [];
    let reads = 0;
    const detail = service.detail.bind(service);
    service.detail = async (c) => {
      reads++;
      if (reading === "fails") throw new ApiError("network");
      return detail(c);
    };
    service.command = async (_, cmd) => {
      log.push(cmd);
      throw new ApiError("unreadable", {
        outcomeUnknown: true,
        failure: { status: 200, requestId: null, retryAfter: null, message: "", code: "", details: null },
      });
    };
    assert.equal(await draft.submit(), false);
    assert.equal(log.length, 1);
    assert.equal(reads, 1);
    assert.ok(!draft.editable && draft.submission && draft.doc);
    assert.equal(draft.error, "Couldn’t connect. Try again.");
    await draft.load();
    assert.equal(log.length, 1);
    await draft.submit();
    assert.equal(log.length, 2);
    assert.deepEqual(log[0], log[1]);
    assert.ok(draft.submission);
  }
});
test("files are scoped per part, accepted only after finish and capped at twenty", async (t) => {
  const { draft } = await setup(t, 2);
  const p = draft.doc!.parts[0]!;
  const file = { name: "a.pdf", size: 6, mime: "application/pdf", uri: "file:///example.pdf" };
  for (let i = 0; i < 20; i++) await draft.attach(p, file);
  await assert.rejects(draft.attach(p, file));
  assert.equal(draft.doc!.files.length, 20);
  assert.equal(review(draft.doc!).required.length, 0);
  await draft.remove(draft.doc!.files[0]!.id);
  assert.equal(draft.doc!.files.length, 19);
});
test("a text part keeps its files, accepts more and is answered by text or files alone", async (t) => {
  const { draft } = await setup(t, 2);
  const p = draft.doc!.parts[0]!;
  const file = { name: "a.pdf", size: 6, mime: "application/pdf", uri: "file:///example.pdf" };
  await draft.attach(p, file);
  assert.ok(await draft.switchMode(p.id, "text", false));
  const text = draft.doc!.parts[0]!;
  assert.equal(mode(text), "text");
  assert.equal(draft.doc!.files.length, 1);
  assert.deepEqual(tally(draft.doc!), { done: 1, total: 1 });
  assert.equal(review(draft.doc!).required.length, 0);
  assert.equal(partProgress(draft.doc!, text), "0 / 1 answered · 1 file");
  await draft.attach(text, file);
  draft.edit(text.questions[0]!.id, "An essay");
  await draft.flush();
  assert.equal(partProgress(draft.doc!, text), "1 / 1 answered · 2 files");
  await draft.remove(draft.doc!.files[0]!.id);
  await draft.remove(draft.doc!.files[0]!.id);
  assert.equal(review(draft.doc!).required.length, 0);
  assert.ok(await draft.switchMode(text.id, "files", true));
  assert.ok(!draft.doc!.answers[text.questions[0]!.id]);
  assert.deepEqual(review(draft.doc!).required.map((x) => x.id), [text.id]);
});
