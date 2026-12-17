import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { AccountScope } from "../core/scope.ts";
import { PreviewExams } from "./previewExams.ts";
import { PreviewWork } from "./previewWork.ts";
import { ExamUploads } from "../features/exams/uploads/model.ts";

async function open(context: TestContext, suffix: string) {
  const service = new PreviewExams();
  const call = { academyId: "puzzle", scope: new AccountScope("preview-student"), signal: new AbortController().signal };
  const list = await new PreviewWork(service).list(call);
  const exam = list.exams.find((item) => item.id.endsWith(suffix));
  assert.ok(exam);
  const flow = service.createFlow({ ...call, examId: exam.id });
  context.after(() => flow.dispose());
  await flow.load();
  assert.equal(flow.getSnapshot().stage, "overview");
  assert.equal(flow.getSnapshot().session, null);
  return flow;
}

test("Puzzle Academy starts explicitly, preserves numbering and pauses twice before finalization", async (context) => {
  const flow = await open(context, "b4");
  await flow.start();
  await setImmediate();
  const session = flow.getSnapshot().session!;
  const first = session.getSnapshot().questions[0]!;
  const deadline = session.getSnapshot().attempt?.cutoffAt;
  session.setAnswer(first.id, { choiceId: first.choices[0]!.id, text: null });
  session.toggleFlag(first.id);
  assert.equal(session.departureQuestion, first.id);
  for (const ordinal of [1, 2]) {
    await session.recordDeparture(session.departureQuestion);
    const snapshot = session.getSnapshot();
    assert.equal(snapshot.departure.count, ordinal);
    assert.equal(snapshot.attempt?.cutoffAt, deadline);
    assert.equal(snapshot.questions.find((item) => item.id === snapshot.currentId)?.number, ordinal + 2);
    assert.ok(snapshot.flagged.has(first.id));
    assert.equal(session.editable, false);
    assert.equal(session.continueAfterDeparture(), true);
  }
  await session.recordDeparture(session.departureQuestion);
  await setImmediate();
  assert.equal(flow.getSnapshot().receipt?.submission?.reason, "kicked");
  assert.equal(flow.getSnapshot().overview?.result, null);
});

test("interrupted submission remains unconfirmed until the existing receipt is recovered", async (context) => {
  const flow = await open(context, "b5");
  await flow.start();
  await setImmediate();
  const session = flow.getSnapshot().session!;
  session.confirmSubmit();
  await setImmediate();
  assert.equal(session.getSnapshot().submitStage, "waiting");
  assert.equal(session.editable, false);
  assert.equal(flow.getSnapshot().receipt, null);
  session.resync();
  await setImmediate();
  assert.equal(flow.getSnapshot().receipt?.submission?.reason, "submitted");
});

test("Puzzle Academy resumes the original deadline, written text and part attachments together", async (context) => {
  const service = new PreviewExams();
  const call = { academyId: "puzzle", scope: new AccountScope("preview-student"), examId: service.list("puzzle")[0]!.id };
  const flow = service.createFlow(call);
  context.after(() => flow.dispose());
  await flow.load();
  await flow.start();
  await setImmediate();
  const session = flow.getSnapshot().session!;
  const question = session.getSnapshot().questions.at(-1)!;
  const uploads = new ExamUploads({ service: service.uploads, call, fence: () => session.credential() });
  context.after(() => uploads.dispose());
  session.goTo(question.id);
  session.setAnswer(question.id, { choiceId: null, text: "5 m/s" });
  session.step(-1);
  assert.equal(uploads.add(question.partId, { uri: "memory:graph", name: "graph.pdf", size: 128, mime: "application/pdf" }), null);
  assert.ok(await uploads.flush());
  await setImmediate();
  const deadline = session.getSnapshot().attempt?.cutoffAt;
  flow.dispose();
  const resumed = service.createFlow(call);
  context.after(() => resumed.dispose());
  await resumed.load();
  assert.equal(resumed.getSnapshot().overview?.action, "resume");
  await resumed.start();
  await setImmediate();
  const editor = resumed.getSnapshot().session!;
  assert.equal(editor.getSnapshot().attempt?.cutoffAt, deadline);
  assert.equal(editor.answer(question.id).text, "5 m/s");
  const files = await service.uploads.list(call, editor.credential()!);
  assert.equal(files[0]?.state, "complete");
  assert.equal(files[0]?.partId, question.partId);
});

test("Puzzle Academy keeps busy attempts closed and only releases the corrected example", async (context) => {
  const busy = await open(context, "b6");
  await busy.start();
  await busy.recheck();
  assert.equal(busy.getSnapshot().stage, "busy");
  for (const suffix of ["b7", "b8", "b9"]) {
    const flow = await open(context, suffix);
    const result = await flow.review();
    assert.ok(result.status === "loaded");
    assert.equal(result.review.status, suffix === "b9" ? "available" : "unavailable");
    assert.equal(flow.getSnapshot().overview?.result?.corrected ?? false, suffix === "b9");
  }
});
