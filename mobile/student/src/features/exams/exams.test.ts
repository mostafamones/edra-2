import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import type { ExamCommand, ExamEntry, ExamOverview, ExamReview } from "../../api/exams.ts";
import { AccountScope } from "../../core/scope.ts";
import { AbsenceClassifier, NO_EVIDENCE, PRESENTATION_GRACE_MS, readHints } from "./departures.ts";
import { acknowledge, createDrafts, current, edit, isAnswered, nextCommand, reconcile, resolve } from "./drafts.ts";
import { entryAction, ExamFlow, PROBE_TIMEOUT_MS, reviewEntry, type AbsenceProbe } from "./flow.ts";
import { journalKey, JOURNAL_SCHEMA, memoryJournal, memoryTokens, readJournal } from "./journal.ts";
import { entrySchedule, examPolicy, formatRemaining, moment, overviewView, points, receiptView, reviewLock, scoreView, startWindow, timeRange } from "./overview.ts";
import { ExamSession } from "./session.ts";
import {
  ACADEMY, ACCOUNT, answering, attempt, ATTEMPT, brief, C, EXAM, FakeClock, FakeExams, NOW, offline, overview, Q, refused, settle,
  terminal, TOKEN, TOKEN2, uuid,
} from "./testSupport.ts";

// ---------------------------------------------------------------------------------------------
// Drafts (same rules as the web model).

const text = (value: string | null) => ({ choiceId: null, text: value });

test("drafts keep later edits on acknowledgment and rebase only unchanged baselines", () => {
  const first = edit(createDrafts({}, 0), "q", text("one"));
  const sent = nextCommand(first, [{ id: "q", kind: "written_work" }], () => true, "key", 1)!;
  const ack = acknowledge(edit(sent.model, "q", text("two")), 1);
  assert.deepEqual(current(ack, "q"), text("two"));
  assert.deepEqual(ack.drafts.q!.baseline, text("one"));
  const edited = edit(createDrafts({ q: text("base") }, 1), "q", text("mine"));
  assert.deepEqual(reconcile(edited, { q: text("base") }, 2).conflicts, {});
  const conflict = reconcile(edited, { q: text("new") }, 2);
  assert.deepEqual(conflict.conflicts.q, text("new"));
  assert.deepEqual(resolve(conflict, "q", "saved").drafts, {});
  assert.deepEqual(resolve(conflict, "q", "mine").drafts.q!.baseline, text("new"));
});

test("drafts batch at most 300, skip unanswerable questions and normalize whitespace", () => {
  let model = createDrafts({}, 0);
  const questions = Array.from({ length: 302 }, (_, n) => ({ id: `q${n}`, kind: "written_work" as const }));
  for (const question of questions) model = edit(model, question.id, text("   "));
  const batch = nextCommand(model, questions, (id) => id !== "q0", "key", 1)!;
  assert.equal(batch.command.answers.length, 300);
  assert.deepEqual(batch.command.answers[0], { questionId: "q1", text: null });
  assert.equal(isAnswered(text(" \n ")), false);
});

test("the journal discards entries of another shape, account or attempt", async () => {
  const store = memoryJournal();
  await store.put(journalKey(ACCOUNT, ATTEMPT), { schema: JOURNAL_SCHEMA, accountId: uuid(9), attemptId: ATTEMPT, examId: EXAM, drafts: {}, seq: 0, inflight: null, submission: null, departure: null, updatedAt: 1 });
  assert.deepEqual(await readJournal(store, ACCOUNT, ATTEMPT), { entry: null, discarded: true });
  assert.equal(store.entries.size, 0);
});

// ---------------------------------------------------------------------------------------------
// Session.

function session(t: TestContext, service: FakeExams, options: { journal?: ReturnType<typeof memoryJournal>; attachments?: { pendingCount(): number; flush(): Promise<boolean> } } = {}) {
  const clock = new FakeClock();
  const journal = options.journal ?? memoryJournal();
  const tokens: string[] = [];
  const s = new ExamSession({
    service, call: { scope: new AccountScope(ACCOUNT), academyId: ACADEMY, examId: EXAM }, journal, token: TOKEN, generation: 1, heartbeatSeconds: 20,
    onToken: (token) => tokens.push(token), now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, attachments: options.attachments,
  });
  t.after(() => s.dispose());
  return { s, clock, journal, tokens };
}

/** A server that accepts saves at increasing versions and answers reads from its own state. */
function server(service: FakeExams, doc = answering()) {
  let version = doc.attempt.answersVersion;
  const answers: Record<string, { choiceId: string | null; text: string | null }> = { ...doc.answers };
  const handled = (command: ExamCommand): unknown => {
    switch (command.operation) {
      case "read":
        return { kind: "state", state: { ...doc, attempt: { ...doc.attempt, answersVersion: version }, answers: { ...answers } } };
      case "renew":
        return { kind: "renewed", expiresAt: NOW, state: brief({ answersVersion: version }) };
      case "release":
        return { kind: "released" };
      case "save":
        for (const a of command.answers) answers[a.questionId] = "text" in a ? { choiceId: null, text: a.text } : { choiceId: a.choiceId, text: null };
        version += 1;
        return { kind: "saved", answersVersion: version, replayed: false, state: brief({ answersVersion: version }) };
      case "submit":
        return { kind: "submitted", replayed: false, state: terminal({ answersVersion: version }) };
      default:
        throw offline();
    }
  };
  service.handle = handled;
  return { handled, answers, get version() { return version; } };
}

test("choices save promptly, never advance, and only acknowledgment marks them saved", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  const { s, clock } = session(t, service);
  await s.start();
  assert.equal(s.getSnapshot().phase, "ready");
  assert.equal(s.getSnapshot().currentId, Q[0]);
  s.setAnswer(Q[0]!, { choiceId: C[1]!, text: null });
  assert.equal(s.questionState(Q[0]!), "pending");
  await clock.advance(0);
  assert.equal(s.questionState(Q[0]!), "answered");
  assert.equal(s.getSnapshot().currentId, Q[0], "MCQ selection never advances");
  assert.deepEqual(backend.answers[Q[0]!], { choiceId: C[1], text: null });
});

test("an uncertain save is retried with the identical key, version and body", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  let fail = true;
  service.handle = (command) => {
    if (command.operation === "save" && fail) { fail = false; throw offline(); }
    return backend.handled(command);
  };
  const { s, clock } = session(t, service);
  await s.start();
  s.setAnswer(Q[2]!, { choiceId: null, text: "essay" });
  await clock.advance(500);
  assert.equal(s.getSnapshot().network, "offline");
  await clock.advance(1000);
  const saves = service.commands.filter((c) => c.operation === "save");
  assert.equal(saves.length, 2);
  assert.deepEqual(saves[0], saves[1]);
  assert.equal(s.questionState(Q[2]!), "answered");
});

test("a pending command journaled before a restart is resent unchanged after recovery", async (t) => {
  const service = new FakeExams();
  server(service);
  const journal = memoryJournal();
  const inflight = { key: uuid(50), generation: 1, expectedVersion: 0, answers: [{ questionId: Q[0]!, choiceId: C[0]! }], seqs: { [Q[0]!]: 1 } };
  await journal.put(journalKey(ACCOUNT, ATTEMPT), {
    schema: JOURNAL_SCHEMA, accountId: ACCOUNT, attemptId: ATTEMPT, examId: EXAM, seq: 1, inflight, submission: null, departure: null, updatedAt: 1,
    drafts: { [Q[0]!]: { value: { choiceId: C[0]!, text: null }, baseline: { choiceId: null, text: null }, seq: 1 } },
  });
  const { s } = session(t, service, { journal });
  await s.start();
  await settle();
  const save = service.commands.find((c) => c.operation === "save");
  assert.deepEqual(save && { key: save.key, expectedVersion: save.expectedVersion, answers: save.answers }, { key: inflight.key, expectedVersion: 0, answers: inflight.answers });
  assert.equal(journal.entries.size, 0, "acknowledged work leaves the journal");
});

test("a lost lease is reclaimed only without a live editor; busy blocks without takeover", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  let busy = true;
  service.handle = (command) => {
    if (command.operation === "renew") return { kind: "editor_lost", reason: "replaced" };
    if (command.operation === "claim") return busy ? { kind: "busy", retryAfter: 5 } : { kind: "claimed", token: TOKEN2, generation: 2, expiresAt: NOW, heartbeatSeconds: 20, leaseSeconds: 60 };
    return backend.handled(command);
  };
  const { s, clock, tokens } = session(t, service);
  await s.start();
  await clock.advance(20_000);
  assert.equal(s.getSnapshot().block?.reason, "busy");
  assert.equal(s.editable, false);
  assert.ok(service.commands.every((c) => c.operation !== "enter"), "no takeover path exists");
  busy = false;
  await clock.advance(10_000);
  assert.equal(s.getSnapshot().phase, "ready");
  assert.deepEqual(tokens, [TOKEN2]);
  assert.equal(s.credential()?.generation, 2);
});

test("reaching the server cutoff freezes editing until the server settles the attempt", async (t) => {
  const service = new FakeExams();
  const backend = server(service, answering({ attempt: attempt({ cutoffAt: "2026-12-16T10:10:30.000Z" }) }));
  let finalized = false;
  service.handle = (command) => {
    if (command.operation === "renew" && finalized) return { kind: "finalized", state: terminal({}, "timer") };
    if (command.operation === "renew") return { kind: "renewed", expiresAt: NOW, state: brief({ cutoffAt: "2026-12-16T10:10:30.000Z" }, "2026-12-16T10:10:31.000Z") };
    return backend.handled(command);
  };
  const { s, clock } = session(t, service);
  await s.start();
  assert.equal(Math.round(s.remaining()! / 1000), 30);
  await clock.advance(30_100);
  assert.equal(s.getSnapshot().phase, "expired");
  s.setAnswer(Q[0]!, { choiceId: C[0]!, text: null });
  assert.equal(s.questionState(Q[0]!), "unanswered", "no edits after the cutoff");
  finalized = true;
  await clock.advance(3_000);
  assert.equal(s.getSnapshot().phase, "finished");
  assert.equal(s.getSnapshot().terminal?.submission?.reason, "timer");
});

test("departures: warn, advance, pause until explicit return, then the third finalizes", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  let count = 0;
  service.handle = (command) => {
    if (command.operation !== "departure") return backend.handled(command);
    count += 1;
    if (count === 3) return { kind: "kicked", departure: { eventId: command.eventId, ordinal: 3, questionId: command.questionId, outcome: "kicked", nextQuestionId: null }, state: terminal({ departureCount: 3 }, "kicked") };
    return { kind: "warned", departure: { eventId: command.eventId, ordinal: count, questionId: command.questionId, outcome: "warned", nextQuestionId: Q[count]! }, state: brief({ departureCount: count }) };
  };
  const { s, journal, clock } = session(t, service);
  await s.start();
  s.setAnswer(Q[0]!, { choiceId: C[0]!, text: null });
  await clock.advance(0);
  const first = s.recordDeparture(Q[0]!);
  assert.equal(s.getSnapshot().departure.paused, true);
  assert.equal(s.editable, false);
  assert.equal((await first)?.kind, "warned");
  assert.equal(s.getSnapshot().currentId, Q[1], "advanced to the next eligible question");
  assert.equal(s.getSnapshot().departure.count, 1);
  assert.equal(await s.recordDeparture(Q[1]!), null, "no second episode before explicit return");
  assert.equal(s.questionState(Q[0]!), "answered", "answered work retained");
  assert.equal(s.continueAfterDeparture(), true);
  assert.equal(s.editable, true);
  s.goTo(Q[0]!);
  assert.equal(s.getSnapshot().currentId, Q[0], "earlier questions stay revisitable");
  await s.recordDeparture(Q[0]!);
  s.continueAfterDeparture();
  await s.recordDeparture(Q[0]!);
  await settle();
  assert.equal(s.getSnapshot().phase, "finished");
  assert.equal(s.getSnapshot().terminal?.submission?.reason, "kicked");
  assert.equal(s.getSnapshot().questions.length, 0);
  assert.equal(journal.entries.size, 0);
  const departures = service.commands.filter((c) => c.operation === "departure");
  assert.equal(new Set(departures.map((d) => d.eventId)).size, 3);
});

test("an undelivered departure is retried with the same event id", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  let fail = true;
  service.handle = (command) => {
    if (command.operation !== "departure") return backend.handled(command);
    if (fail) { fail = false; throw offline(); }
    return { kind: "warned", departure: { eventId: command.eventId, ordinal: 1, questionId: command.questionId, outcome: "warned", nextQuestionId: null }, state: brief({ departureCount: 1 }) };
  };
  const { s, clock } = session(t, service);
  await s.start();
  void s.recordDeparture(Q[0]!);
  await clock.advance(1_000);
  const events = service.commands.filter((c) => c.operation === "departure");
  assert.equal(events.length, 2);
  assert.equal(events[0]!.eventId, events[1]!.eventId);
  assert.equal(s.getSnapshot().departure.count, 1);
});

test("explicit submit: one key, uploads_pending returns to the exam without retrying", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  let refuse = true;
  service.handle = (command) => {
    if (command.operation === "submit" && refuse) { refuse = false; throw refused("uploads_pending", "Files still uploading."); }
    return backend.handled(command);
  };
  const { s, clock } = session(t, service);
  await s.start();
  s.confirmSubmit();
  await clock.advance(60_000);
  assert.equal(s.getSnapshot().phase, "ready");
  assert.equal(s.getSnapshot().notice, "Files still uploading.");
  assert.equal(service.commands.filter((c) => c.operation === "submit").length, 1, "no automatic retry");
  s.confirmSubmit();
  await settle();
  assert.equal(s.getSnapshot().phase, "finished");
  assert.equal(s.getSnapshot().terminal?.submission?.reason, "submitted");
});

test("an interrupted submit resolves the same attempt with the same key", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  let fail = true;
  service.handle = (command) => {
    if (command.operation === "submit" && fail) { fail = false; throw offline(); }
    if (command.operation === "submit") return { ...(backend.handled(command) as object), replayed: true };
    return backend.handled(command);
  };
  const { s, clock } = session(t, service);
  await s.start();
  s.setAnswer(Q[0]!, { choiceId: C[0]!, text: null });
  s.confirmSubmit();
  await settle();
  assert.equal(s.getSnapshot().submitStage, "waiting");
  await clock.advance(1_000);
  const submits = service.commands.filter((c) => c.operation === "submit");
  assert.equal(submits.length, 2);
  assert.deepEqual(submits[0], submits[1]);
  assert.equal(submits[0]!.expectedVersion, 1, "submits the acknowledged version after flushing answers");
  assert.equal(s.getSnapshot().phase, "finished");
});

test("attachments that cannot flush keep the submission from being sent", async (t) => {
  const service = new FakeExams();
  server(service);
  const { s } = session(t, service, { attachments: { pendingCount: () => 1, flush: async () => false } });
  await s.start();
  s.confirmSubmit();
  await settle();
  assert.equal(s.getSnapshot().phase, "ready");
  assert.ok(s.getSnapshot().notice);
  assert.ok(service.commands.every((c) => c.operation !== "submit"));
});

test("a confirmed submission keeps the editor credential for flushing queued uploads, then submits", async (t) => {
  const service = new FakeExams();
  server(service);
  const seen: (string | null)[] = [];
  let pending = 1;
  let ref: ExamSession | null = null;
  const attachments = {
    pendingCount: () => pending,
    flush: async () => {
      const credential = ref!.credential();
      seen.push(credential?.token ?? null);
      assert.ok(service.commands.every((c) => c.operation !== "submit"), "flush runs before submit is sent");
      pending = 0;
      return credential !== null;
    },
  };
  const { s } = session(t, service, { attachments });
  ref = s;
  await s.start();
  s.confirmSubmit();
  assert.equal(s.getSnapshot().phase, "submitting");
  assert.equal(s.credential()?.token, TOKEN, "still usable while flushing");
  await settle();
  assert.deepEqual(seen, [TOKEN]);
  assert.equal(service.commands.filter((c) => c.operation === "submit").length, 1);
  assert.equal(s.getSnapshot().phase, "finished");
  assert.equal(s.credential(), null, "no credential after finalization");
});

test("losing authority drops the question material", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  service.handle = (command) => {
    if (command.operation === "renew") throw refused("not_eligible");
    return backend.handled(command);
  };
  const { s, clock } = session(t, service);
  await s.start();
  await clock.advance(20_000);
  assert.equal(s.getSnapshot().block?.reason, "not_eligible");
  assert.equal(s.getSnapshot().questions.length, 0);
  assert.equal(s.credential(), null);
});

test("finalization elsewhere during a save is terminal and clears pending work", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  service.handle = (command) => {
    if (command.operation === "save") return { kind: "finalized", acknowledged: false, state: terminal({}, "window_closed") };
    return backend.handled(command);
  };
  const { s, journal, clock } = session(t, service);
  await s.start();
  s.setAnswer(Q[0]!, { choiceId: C[0]!, text: null });
  await clock.advance(0);
  assert.equal(s.getSnapshot().phase, "finished");
  assert.equal(journal.entries.size, 0);
  assert.equal(s.getSnapshot().drafts.saved[Q[0]!], undefined);
});

// ---------------------------------------------------------------------------------------------
// Lifecycle classification.

const EVIDENCE = { tracked: true, lockDetectable: true, locked: false, call: false };
const ev = (patch: Partial<typeof EVIDENCE> = {}) => ({ ...EVIDENCE, ...patch });

test("only an armed background absence counts; inactive alone, presentations, locks and calls never do", () => {
  let time = 0;
  const external = { at: Number.NaN, covers(at: number) { return at === this.at; } };
  const c = new AbsenceClassifier(() => time, [external]);
  const ctx = () => ({ armed: true, questionId: Q[0]! });
  const absence = (hints = ev(), states: ("inactive" | "background")[] = ["inactive", "background"]) => {
    for (const state of states) c.transition(state, ctx);
    time += 10_000;
    c.transition("inactive", ctx);
    assert.equal(c.transition("active", ctx), "returned");
    return c.classify(hints);
  };
  c.transition("inactive", ctx);
  assert.equal(c.transition("active", ctx), null, "a system prompt or Control Center never opens an absence");
  assert.deepEqual(absence(), { kind: "departure", candidate: { startedAt: 0, questionId: Q[0] } });
  assert.equal(absence(ev(), ["background", "background", "background"])?.kind, "departure", "coalesced callbacks are one candidate");
  assert.deepEqual(absence(ev({ locked: true })), { kind: "exempt", reason: "locked" });
  assert.deepEqual(absence(ev({ call: true })), { kind: "exempt", reason: "call" });
  const end = c.beginPresentation();
  assert.deepEqual(absence(), { kind: "exempt", reason: "presentation" });
  end();
  time += 1;
  // A late return from the picker within the grace window is still part of it.
  c.transition("background", ctx);
  c.transition("active", ctx);
  assert.deepEqual(c.classify(ev()), { kind: "exempt", reason: "presentation" });
  time += PRESENTATION_GRACE_MS;
  assert.equal(absence()?.kind, "departure");
  external.at = time;
  assert.deepEqual(absence(), { kind: "exempt", reason: "presentation" }, "the uploads picker registry exempts too");
  const disarmed = new AbsenceClassifier(() => 0);
  disarmed.transition("background", () => ({ armed: false, questionId: null }));
  disarmed.transition("active", ctx);
  assert.deepEqual(disarmed.classify(ev()), { kind: "exempt", reason: "disarmed" });
});

// ---------------------------------------------------------------------------------------------
test("missing or incomplete native evidence leaves an absence unclassified, never counted", () => {
  let time = 0;
  const c = new AbsenceClassifier(() => time);
  const ctx = () => ({ armed: true, questionId: Q[0]! });
  const absence = (hints: Parameters<AbsenceClassifier["classify"]>[0]) => {
    c.transition("background", ctx);
    time += 20_000;
    c.transition("active", ctx);
    return c.classify(hints);
  };
  const unclassified = { kind: "exempt", reason: "unclassified" };
  assert.deepEqual(absence(NO_EVIDENCE), unclassified, "no module or a failed probe");
  assert.deepEqual(absence(ev({ tracked: false })), unclassified, "not observed from the start");
  assert.deepEqual(absence(ev({ lockDetectable: false })), unclassified, "a lock cannot be ruled out (iOS without a passcode or a suspended app)");
  assert.deepEqual(absence(ev({ lockDetectable: false, locked: true })), { kind: "exempt", reason: "locked" });
  assert.equal(absence(ev())?.kind, "departure", "complete evidence keeps deliberate switches countable");
  for (const bad of [null, undefined, "x", {}, { tracked: "yes", lockDetectable: true, locked: false, call: false }, { tracked: true, lockDetectable: true, locked: false }]) {
    assert.deepEqual(readHints(bad), NO_EVIDENCE);
  }
  assert.deepEqual(readHints({ tracked: true, lockDetectable: true, locked: false, call: true, extra: 1 }), ev({ call: true }));
});

// Flow.

function flow(t: TestContext, service: FakeExams, probe?: AbsenceProbe | null) {
  const clock = new FakeClock();
  const scope = new AccountScope(ACCOUNT);
  const tokens = memoryTokens();
  let emit: (state: "active" | "background" | "inactive") => void = () => {};
  const awake: boolean[] = [];
  let hints = ev();
  const f = new ExamFlow({
    service, call: { scope, academyId: ACADEMY, examId: EXAM }, journal: memoryJournal(), tokens,
    lifecycle: { subscribe: (listener) => { emit = listener; return () => { emit = () => {}; }; } },
    absence: probe === null ? undefined : probe ?? { begin: () => {}, end: async () => hints },
    keepAwake: (on) => awake.push(on), now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
  });
  t.after(() => f.dispose());
  return { f, clock, scope, tokens, awake, emit: (state: "active" | "background" | "inactive") => emit(state), setHints: (h: typeof hints) => { hints = h; } };
}

test("opening the overview has no side effect; Start is explicit and busy offers only a recheck", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  let busy = true;
  service.handle = (command) => {
    if (command.operation === "enter") return { attempt: attempt(), active: true, editor: busy ? { status: "busy", retryAfter: 20 } : null };
    if (command.operation === "claim") return { kind: "claimed", token: TOKEN, generation: 3, expiresAt: NOW, heartbeatSeconds: 20, leaseSeconds: 60 };
    return backend.handled(command);
  };
  const { f, tokens, awake } = flow(t, service);
  await f.load();
  assert.equal(f.getSnapshot().stage, "overview");
  assert.equal(service.commands.length, 0, "no command before Start");
  assert.equal(overviewView(f.getSnapshot().overview!).primary, "start");
  await f.start();
  assert.equal(f.getSnapshot().stage, "busy");
  assert.equal(f.getSnapshot().busyRetryAfter, 20);
  busy = false;
  await f.recheck();
  await settle();
  assert.equal(f.getSnapshot().stage, "answering");
  assert.deepEqual(service.ops().slice(0, 2), ["enter", "claim"]);
  assert.equal(service.commands[1]!.operation === "claim" && service.commands[1]!.token, null);
  assert.equal(tokens.entries.get(`${ACCOUNT}:${EXAM}`), TOKEN);
  assert.deepEqual(awake, [true]);
  assert.equal(f.getSnapshot().session?.getSnapshot().phase, "ready");
});

test("an interrupted start can be retried explicitly without overlapping or taking over an editor", async (t) => {
  const service = new FakeExams();
  const { f } = flow(t, service);
  await f.load();
  const sent = Promise.withResolvers<ExamEntry>();
  service.handle = () => sent.promise;
  const starting = f.start();
  await f.start();
  await f.load();
  assert.equal(f.getSnapshot().stage, "entering");
  assert.deepEqual(service.ops(), ["enter"]);
  assert.equal(service.overviews, 1);
  sent.reject(offline());
  await starting;
  assert.equal(f.getSnapshot().failure?.outcomeUnknown, true);
  assert.equal(entryAction(f.getSnapshot()), "start");

  service.overviewValue = () => { throw offline(false); };
  await f.load();
  assert.equal(f.getSnapshot().failure?.outcomeUnknown, true, "a failed refresh cannot resolve interrupted entry");

  service.handle = () => ({ attempt: attempt(), active: true, editor: { status: "busy", retryAfter: 30 } });
  await f.start();
  assert.equal(f.getSnapshot().stage, "busy", "the server may still hold the lease from the first enter");
  await f.start();
  assert.deepEqual(service.commands, [{ operation: "enter", token: null }, { operation: "enter", token: null }]);
});

test("resume retry uses the same stored token and clears the transient entry failure", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  service.overviewValue = overview({ action: "resume", attempt: attempt() });
  const { f, tokens } = flow(t, service);
  await tokens.set(ACCOUNT, EXAM, TOKEN);
  await f.load();
  service.handle = () => { throw offline(false); };
  await f.start();
  assert.equal(entryAction(f.getSnapshot()), "resume");
  service.handle = (command) => command.operation === "enter"
    ? { attempt: attempt(), active: true, editor: { status: "claimed", token: TOKEN, generation: 1, expiresAt: NOW, heartbeatSeconds: 20, leaseSeconds: 60 } }
    : backend.handled(command);
  await f.start();
  await settle();
  assert.deepEqual(service.commands.slice(0, 2), [{ operation: "enter", token: TOKEN }, { operation: "enter", token: TOKEN }]);
  assert.equal(f.getSnapshot().stage, "answering");
  assert.equal(f.getSnapshot().failure, null);
});

test("only the latest refresh can change the overview, errors or refresh indicator", async (t) => {
  const service = new FakeExams();
  const { f } = flow(t, service);
  await f.load();
  const older = Promise.withResolvers<ExamOverview>();
  const latest = Promise.withResolvers<ExamOverview>();
  let olderSignal: AbortSignal | undefined;
  service.overviewValue = ({ signal }) => { olderSignal = signal; return older.promise; };
  const staleLoad = f.load();
  assert.equal(f.getSnapshot().refreshing, true);
  service.overviewValue = () => latest.promise;
  const latestLoad = f.load();
  assert.equal(olderSignal?.aborted, true);
  older.reject(refused("not_eligible"));
  await staleLoad;
  assert.equal(f.getSnapshot().refreshing, true);
  assert.equal(f.getSnapshot().failure, null);
  const closed = overview({ action: "no_new_starts", phase: "closed" });
  latest.resolve(closed);
  await latestLoad;
  assert.equal(f.getSnapshot().refreshing, false);
  assert.equal(f.getSnapshot().overview, closed);
  assert.equal(entryAction(f.getSnapshot()), null);
});

test("resume presents the stored claim token, and a background absence records one departure", async (t) => {
  const service = new FakeExams();
  service.overviewValue = overview({ action: "resume", attempt: attempt() });
  const backend = server(service);
  service.handle = (command) => {
    if (command.operation === "enter") return { attempt: attempt(), active: true, editor: { status: "claimed", token: TOKEN, generation: 1, expiresAt: NOW, heartbeatSeconds: 20, leaseSeconds: 60 } };
    if (command.operation === "departure") return { kind: "warned", departure: { eventId: command.eventId, ordinal: 1, questionId: command.questionId, outcome: "warned", nextQuestionId: Q[1]! }, state: brief({ departureCount: 1 }) };
    return backend.handled(command);
  };
  const { f, tokens, emit, setHints, clock } = flow(t, service);
  await tokens.set(ACCOUNT, EXAM, TOKEN);
  await f.load();
  await f.start();
  await settle();
  assert.equal(service.commands[0]!.operation === "enter" && service.commands[0]!.token, TOKEN);
  setHints(ev({ locked: true }));
  emit("background");
  emit("active");
  await settle();
  assert.equal(service.ops().filter((op) => op === "departure").length, 0, "a screen lock is exempt");
  setHints(ev());
  await f.exempt("camera", async () => { emit("background"); emit("active"); await settle(); });
  assert.equal(service.ops().filter((op) => op === "departure").length, 0, "the camera is exempt");
  // Past the grace window, a deliberate switch counts once despite repeated callbacks.
  clock.time += PRESENTATION_GRACE_MS;
  emit("inactive");
  emit("background");
  emit("background");
  emit("active");
  await settle();
  const departures = service.commands.filter((c) => c.operation === "departure");
  assert.equal(departures.length, 1);
  assert.equal(departures[0]!.operation === "departure" && departures[0]!.questionId, Q[0]);
  const session = f.getSnapshot().session!;
  assert.equal(session.getSnapshot().departure.paused, true);
  assert.equal(session.getSnapshot().departure.count, 1);
});

test("finishing clears the stored token and reloads the overview for the receipt", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  service.handle = (command) => {
    if (command.operation === "enter") return { attempt: attempt(), active: true, editor: { status: "claimed", token: TOKEN, generation: 1, expiresAt: NOW, heartbeatSeconds: 20, leaseSeconds: 60 } };
    return backend.handled(command);
  };
  const { f, tokens, awake } = flow(t, service);
  await f.load();
  await f.start();
  await settle();
  service.overviewValue = overview({ action: "submitted", submission: { source: "online", reason: "submitted", submittedAt: NOW, processedAt: NOW } });
  f.getSnapshot().session!.confirmSubmit();
  await settle();
  assert.equal(f.getSnapshot().stage, "finished");
  assert.equal(f.getSnapshot().receipt?.submission?.reason, "submitted");
  assert.equal(tokens.entries.size, 0);
  assert.deepEqual(awake, [true, false]);
  assert.equal(overviewView(f.getSnapshot().overview!).awaitingResult, true);
  assert.equal(overviewView(f.getSnapshot().overview!).primary, null);
});

test("an automatic closure keeps its confirmed receipt when the post-finish refresh fails", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  const endedAt = "2026-12-17T00:00:00Z";
  const ended = { ...terminal({}, "window_closed"), serverNow: endedAt };
  service.handle = (command) => {
    if (command.operation === "enter") return { attempt: attempt(), active: true, editor: { status: "claimed", token: TOKEN, generation: 1, expiresAt: NOW, heartbeatSeconds: 20, leaseSeconds: 60 } };
    if (command.operation === "submit") return { kind: "finalized", replayed: false, state: ended };
    return backend.handled(command);
  };
  const { f } = flow(t, service);
  await f.load();
  await f.start();
  await settle();
  service.overviewValue = () => { throw offline(false); };
  f.getSnapshot().session!.confirmSubmit();
  await settle();
  const state = f.getSnapshot();
  assert.equal(state.stage, "finished");
  assert.equal(state.failure?.code, "unavailable");
  assert.equal(state.refreshing, false);
  assert.deepEqual(receiptView(state.overview, state.receipt), { submission: ended.submission, now: endedAt, closure: "Closed" });
  assert.equal(entryAction(state), null);
  assert.equal(moment(ended.submission!.submittedAt, endedAt), "16 Dec, 12:10 PM");
});

test("the account scope ending revokes the flow and its material at once", async (t) => {
  const service = new FakeExams();
  const backend = server(service);
  service.handle = (command) => {
    if (command.operation === "enter") return { attempt: attempt(), active: true, editor: { status: "claimed", token: TOKEN, generation: 1, expiresAt: NOW, heartbeatSeconds: 20, leaseSeconds: 60 } };
    return backend.handled(command);
  };
  const { f, scope } = flow(t, service);
  await f.load();
  await f.start();
  await settle();
  const session = f.getSnapshot().session!;
  scope.end();
  assert.equal(f.getSnapshot().stage, "failed");
  assert.equal(f.getSnapshot().failure?.code, "forbidden");
  assert.equal(session.getSnapshot().questions.length, 0);
  assert.equal(f.getSnapshot().session, null);
});

test("the review gate is the server's: unavailable reasons and failures replace what was shown", async (t) => {
  const service = new FakeExams();
  const { f } = flow(t, service);
  service.overviewValue = publishedOverview();
  await f.load();
  assert.deepEqual(await f.review(), { status: "loaded", review: { status: "unavailable", accountId: ACCOUNT, serverNow: NOW, reason: "awaiting_result" } });
  assert.deepEqual(reviewEntry(f.getSnapshot()), { status: "locked", detail: "Waiting for your full result" });
  await f.load();
  assert.deepEqual(reviewEntry(f.getSnapshot()), { status: "ready", warning: null });

  service.reviewValue = refused("not_eligible");
  assert.equal((await f.review()).status, "failed");
  assert.deepEqual(reviewEntry(f.getSnapshot()), { status: "locked", detail: "Refused" });
  await f.load();
  assert.deepEqual(reviewEntry(f.getSnapshot()), { status: "ready", warning: null });

  service.reviewValue = offline(false);
  await f.review();
  assert.equal(reviewEntry(f.getSnapshot()).status, "ready", "a transport failure can be retried");
  await f.load();
  assert.deepEqual(reviewEntry(f.getSnapshot()), { status: "ready", warning: null });
});

const availableReview: ExamReview = { status: "available", accountId: ACCOUNT, serverNow: NOW, source: "online", notes: "", parts: [] };
function publishedOverview() {
  return overview({
    phase: "closed", action: "submitted",
    submission: { source: "online", reason: "submitted", submittedAt: NOW, processedAt: NOW },
    result: { total: "8", maxScore: "10", publishedAt: NOW, corrected: false, correctedAt: null },
  });
}

test("eligibility loss cancels in-flight review and drops any open answer material", async (t) => {
  const service = new FakeExams();
  const { f } = flow(t, service);
  service.overviewValue = publishedOverview();
  await f.load();
  service.reviewValue = availableReview;
  await f.review();
  assert.equal(reviewEntry(f.getSnapshot()).status, "open");

  service.overviewValue = { ...publishedOverview(), result: null };
  await f.load();
  assert.equal(f.getSnapshot().review.status, "idle");
  assert.equal(reviewEntry(f.getSnapshot()).status, "locked");

  service.overviewValue = publishedOverview();
  await f.load();
  const late = Promise.withResolvers<ExamReview>();
  service.reviewValue = () => late.promise;
  const checking = f.review();
  assert.equal(reviewEntry(f.getSnapshot()).status, "checking");
  service.overviewValue = { ...publishedOverview(), result: null };
  await f.load();
  late.resolve(availableReview);
  await checking;
  service.overviewValue = publishedOverview();
  await f.load();
  assert.deepEqual(reviewEntry(f.getSnapshot()), { status: "ready", warning: null });
});

test("review image denial immediately relocks without another review request", async (t) => {
  const service = new FakeExams();
  const { f } = flow(t, service);
  service.overviewValue = publishedOverview();
  service.reviewValue = availableReview;
  await f.load();
  await f.review();
  assert.equal(reviewEntry(f.getSnapshot()).status, "open");
  assert.deepEqual(await f.reviewImages([Q[0]!]), { kind: "unavailable" });
  assert.equal(service.reviews, 1);
  assert.deepEqual(reviewEntry(f.getSnapshot()), { status: "locked", detail: "Answer review isn’t available" });
});

test("countdown text rounds up and never goes negative", () => {
  assert.equal(formatRemaining(61_001), "1:02");
  assert.equal(formatRemaining(3_600_000), "1:00:00");
  assert.equal(formatRemaining(-5), "0:00");
  assert.equal(formatRemaining(null), "");
});

test("the flow never counts a background absence without trustworthy native evidence", async (t) => {
  const enterHandler = (service: FakeExams) => {
    const backend = server(service);
    service.handle = (command) => {
      if (command.operation === "enter") return { attempt: attempt(), active: true, editor: { status: "claimed", token: TOKEN, generation: 1, expiresAt: NOW, heartbeatSeconds: 20, leaseSeconds: 60 } };
      if (command.operation === "departure") return { kind: "warned", departure: { eventId: command.eventId, ordinal: 1, questionId: command.questionId, outcome: "warned", nextQuestionId: null }, state: brief({ departureCount: 1 }) };
      return backend.handled(command);
    };
  };
  const cases: [string, AbsenceProbe | null][] = [
    ["no native module", null],
    ["end throws", { begin: () => {}, end: async () => { throw new Error("native"); } }],
    ["begin throws", { begin: () => { throw new Error("native"); }, end: async () => ev() }],
    ["malformed result", { begin: () => {}, end: async () => ({ locked: false, call: false }) as never }],
    ["no passcode on iOS", { begin: () => {}, end: async () => ev({ lockDetectable: false }) }],
    ["not tracked from the start", { begin: () => {}, end: async () => ev({ tracked: false }) }],
  ];
  for (const [label, probe] of cases) {
    const service = new FakeExams();
    enterHandler(service);
    const { f, emit } = flow(t, service, probe);
    await f.load();
    await f.start();
    await settle();
    emit("background");
    emit("active");
    await settle();
    assert.equal(service.ops().filter((op) => op === "departure").length, 0, label);
    assert.equal(f.getSnapshot().session!.editable, true, label);
  }
  // A probe that never answers times out as no evidence.
  const service = new FakeExams();
  enterHandler(service);
  const { f, emit, clock } = flow(t, service, { begin: () => {}, end: () => new Promise(() => {}) });
  await f.load();
  await f.start();
  await settle();
  emit("background");
  emit("active");
  await clock.advance(PROBE_TIMEOUT_MS);
  assert.equal(service.ops().filter((op) => op === "departure").length, 0, "probe timeout");
});

// ---------------------------------------------------------------------------------------------
// Overview and receipt copy (Cairo time).

test("overview rows use Cairo times, a shared meridiem and the day relative to the server", () => {
  const now = "2026-12-14T17:00:00Z"; // 7:00 PM Cairo
  assert.equal(moment("2026-12-14T19:36:00Z", now), "9:36 PM");
  assert.equal(moment("2026-12-15T19:36:00Z", now), "15 Dec, 9:36 PM");
  assert.equal(timeRange("2026-12-14T19:00:00Z", "2026-12-14T20:00:00Z"), "9:00–10:00 PM");
  assert.equal(timeRange("2026-12-14T09:30:00Z", "2026-12-14T11:00:00Z"), "11:30 AM–1:00 PM");
  assert.deepEqual(startWindow({ opensAt: "2026-12-14T19:00:00Z", closesAt: "2026-12-14T20:00:00Z", serverNow: now }), {
    label: "Start today",
    value: "9:00–10:00 PM",
  });
  assert.equal(startWindow({ opensAt: "2026-12-15T19:00:00Z", closesAt: "2026-12-15T20:00:00Z", serverNow: now })?.label, "Start tomorrow");
  assert.deepEqual(startWindow({ opensAt: null, closesAt: "2026-12-14T20:00:00Z", serverNow: now }), { label: "Last start", value: "10:00 PM" });
  assert.equal(startWindow({ opensAt: null, closesAt: null, serverNow: now }), null);
});

test("instructions state the timer, actual closure and departure policy from real data", () => {
  const now = "2026-12-14T17:00:00Z";
  const [timer, departures] = examPolicy({ timeLimitMinutes: 45, actualClosesAt: "2026-12-14T20:02:00Z", serverNow: now });
  assert.match(timer!, /time runs out or the exam closes at 10:02 PM, whichever comes first/);
  assert.match(departures!, /third departure submits your saved answers/);
  assert.deepEqual(examPolicy({ timeLimitMinutes: null, actualClosesAt: "2026-12-14T20:02:00Z", serverNow: now })[0], "Your saved answers are submitted when the exam closes at 10:02 PM.");
  assert.equal(examPolicy({ timeLimitMinutes: null, actualClosesAt: null, serverNow: now }).length, 1);
});

test("closed and archived exams do not suggest a start window, live cutoff or departure policy", () => {
  for (const phase of ["closed", "archived"] as const) {
    const closed = overview({ phase, action: "no_new_starts" });
    assert.deepEqual(entrySchedule(closed), { timing: null, policy: [] });
    assert.deepEqual(entrySchedule({ ...closed, attempt: attempt() }), { timing: null, policy: [] });
  }
  const resume = overview({ phase: "headroom", action: "resume", attempt: attempt() });
  assert.equal(entrySchedule(resume).timing?.label, "Ends");
  assert.equal(entrySchedule(resume).policy.length, 2);
});

test("receipt shows the official total as a percentage and follows the review truth table", () => {
  const result = { total: "8.00", maxScore: "10.00", publishedAt: NOW, corrected: false, correctedAt: null };
  assert.deepEqual(scoreView(result), { ratio: 0.8, percent: 80, total: "8", max: "10" });
  assert.equal(scoreView({ ...result, maxScore: "0" }).percent, null);
  assert.equal(points("8.50"), "8.5");
  assert.equal(points("12"), "12");
  const now = "2026-12-14T17:00:00Z";
  const closes = "2026-12-14T20:02:00Z";
  assert.equal(reviewLock({ result: null, phase: "closed", actualClosesAt: closes, serverNow: now }), "Waiting for your full result");
  assert.equal(reviewLock({ result, phase: "headroom", actualClosesAt: closes, serverNow: now }), "Waiting for solutions at 10:02 PM");
  assert.equal(reviewLock({ result, phase: "closed", actualClosesAt: closes, serverNow: now }), null);
});
