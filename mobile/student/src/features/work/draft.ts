import { ApiError } from "../../api/client.ts";
import type { Answers, Assignment, Command, Editor, LocalFile, Part, Reply, Target, WorkService } from "../../api/work.ts";
import { Model } from "../../core/model.ts";
import { linkSignals } from "../../core/scope.ts";
import { mode, review, reasons, uploads } from "./work.ts";

type Save = Extract<Command, { operation: "save" }>;
type Submission = Extract<Command, { operation: "submit" }>;
const reason = (error: unknown) => (error instanceof ApiError ? (error.failure?.details as { reason?: string } | null)?.reason : undefined);
const refused = (e: unknown): e is ApiError =>
  e instanceof ApiError && !!e.failure && e.failure.status >= 400 && e.failure.status < 500 && e.failure.status !== 429;
// The server reloads these: the document changed under us or the key was reused. Read again, then write with a new key.
const refresh = (e: unknown) => reason(e) === "question_excluded" || (e instanceof ApiError && e.failure?.code === "IDEMPOTENCY_CONFLICT");
/** The draft already showed why this failed; callers must not replace that message with a generic one. */
export class Reported extends Error {}
const answerable = (d: Editor, id: string) => d.parts.some((p) => mode(p) !== "files" && p.questions.some((q) => q.id === id && !q.excluded));
export class Draft extends Model {
  readonly service: WorkService;
  readonly call: Target;
  readonly token: string;
  uploading?: string;
  detail?: Assignment;
  doc?: Editor;
  busy = false;
  locked = false;
  working = false;
  error = "";
  saving = false;
  failed = false;
  submission?: Submission;
  conflicts: string[] = [];
  local: Answers = {};
  /** Another editor took over. Local differences stay until an explicit takeover rebases them. */
  stale = false;
  /** Accepted scans (attached with `source: "scan"`) per part, so the capture screen can observe a (retried) success. */
  acceptedScans: Record<string, number> = {};
  /** Successful mode switches per part, including retried ones. A switch keeps the part's files; leaving text clears its text. */
  modeChanges: Record<string, number> = {};
  // Conflicts the student has not settled. They survive a lost editor so a same-record takeover asks again.
  private unresolved = new Set<string>();
  private renewError = "";
  private save?: Save;
  private flight?: Promise<boolean>;
  private timer?: ReturnType<typeof setTimeout>;
  private lease?: ReturnType<typeof setInterval>;
  private retryAction?: () => Promise<boolean>;
  private controller = new AbortController();
  private linked: ReturnType<typeof linkSignals>;
  constructor(service: WorkService, target: Omit<Target, "signal">) {
    super();
    this.service = service;
    this.token = service.key();
    this.linked = linkSignals(target.scope.signal, this.controller.signal);
    this.call = { ...target, signal: this.linked.signal };
    this.call.signal.addEventListener("abort", () => {
      clearInterval(this.lease);
      clearTimeout(this.timer);
      this.doc = undefined;
      this.detail = undefined;
      this.local = {};
      this.uploading = undefined;
      this.retryAction = undefined;
      this.save = undefined;
      this.submission = undefined;
      this.conflicts = [];
      this.unresolved.clear();
      this.stale = false;
      this.changed();
    });
  }
  dispose() {
    this.controller.abort();
    this.linked.dispose();
  }
  get active() {
    return !this.call.signal.aborted;
  }
  get dirty() {
    return !!this.save || Object.keys(this.local).length > 0;
  }
  get canRetry() {
    return !!this.retryAction;
  }
  get editable() {
    return this.active && !!this.doc && !this.locked && !this.working && !this.submission && !this.conflicts.length && !this.retryAction;
  }
  get view() {
    return this.doc && { ...this.doc, answers: { ...this.doc.answers, ...this.local } };
  }
  private async send(cmd: Command) {
    if (!this.active) throw Error();
    const r = await this.service.command(this.call, cmd);
    if (!this.active) throw Error();
    return r;
  }
  private stop() {
    this.locked = true;
    clearInterval(this.lease);
    clearTimeout(this.timer);
    this.retryAction = undefined;
    this.save = undefined;
    // Hide the prompt while editing is stopped, but remember it: the local answer is still unsettled.
    for (const id of this.conflicts) this.unresolved.add(id);
    this.conflicts = [];
  }
  private markStale() {
    this.stop();
    this.stale = true;
    this.error = "Editing moved to another device.";
    void this.status();
  }
  private failure(e: unknown) {
    if (!this.active) return;
    if (e instanceof Reported) return this.changed();
    const f = e instanceof ApiError ? e.failure : null,
      why = reason(e);
    if (f && [401, 403, 404].includes(f.status)) {
      this.stop();
      this.doc = undefined;
      this.detail = undefined;
      this.local = {};
      this.unresolved.clear();
      this.submission = undefined;
      this.stale = false;
      this.error = "This assignment is no longer available.";
    } else if (why === "editor_stale") {
      this.markStale();
    } else if (why && Object.hasOwn(reasons, why)) {
      this.stop();
      this.error = f?.message || "Editing stopped. Reopen this assignment.";
      void this.status();
    } else
      this.error =
        f?.status === 429 ? `Try again in ${f.retryAfter ?? 60} seconds.` : f?.status === 409 ? f.message : "Couldn’t connect. Try again.";
    this.changed();
  }
  private async run(action: () => Promise<void>) {
    if (this.working || !this.active) return false;
    this.working = true;
    this.error = "";
    this.changed();
    try {
      await action();
      return this.active;
    } catch (e) {
      this.failure(e);
      return false;
    } finally {
      this.working = false;
      if (this.active) this.changed();
    }
  }
  /** Trusted status (`GET` detail). A receipt or result ends editing; otherwise an unresolved submission stays retryable. */
  private async status(reading = false) {
    try {
      const d = await this.service.detail(this.call);
      if (!this.active) return;
      this.detail = d;
      if (d.receipt || d.result) {
        this.stop();
        this.doc = undefined;
        this.local = {};
        this.unresolved.clear();
        this.submission = undefined;
        this.stale = false;
        this.error = "";
      } else if (!d.canEdit) {
        this.stop();
        this.stale = false;
      } else if (this.submission && reading) this.error = "No receipt yet.";
      this.changed();
    } catch (e) {
      if (reading) throw e;
    }
  }
  load() {
    return this.run(() => this.status(true));
  }
  claim(transfer = false) {
    return this.run(async () => {
      const r = await this.send({ operation: "claim", token: this.token, transfer });
      this.busy = "busy" in r;
      if (this.busy) return;
      if (!("parts" in r)) throw Error();
      const old = this.doc;
      this.doc = r;
      this.locked = false;
      this.stale = false;
      this.failed = false;
      this.save = undefined;
      this.retryAction = undefined;
      this.renewError = "";
      // Never carry answers across records; within the record, rebase them on the trusted document.
      if (old?.recordId === r.recordId) this.rebase(old, [...this.unresolved]);
      else {
        this.local = {};
        this.conflicts = [];
        this.unresolved.clear();
      }
      clearInterval(this.lease);
      this.lease = setInterval(() => void this.renew(), 30000);
      if (this.dirty && !this.conflicts.length) this.timer = setTimeout(() => void this.flush(), 650);
    });
  }
  /** Explicit takeover after another device claimed the editor. */
  takeover() {
    return this.claim(true);
  }
  private accept(r: Reply) {
    if (!("parts" in r)) throw Error();
    if (this.doc && (this.doc.recordId !== r.recordId || this.doc.generation !== r.generation)) {
      this.markStale();
      return;
    }
    this.doc = r;
  }
  // Keep the lease while the student settles a conflict, a failed change or an unconfirmed submission.
  async renew() {
    if (!this.active || !this.doc || this.locked) return;
    const version = this.doc.version;
    try {
      const r = await this.send({ operation: "renew", token: this.token });
      if (!this.doc || this.locked) return;
      if (this.renewError && this.error === this.renewError) this.error = "";
      this.renewError = "";
      if ("leaseUntil" in r && r.leaseUntil) this.doc.leaseUntil = r.leaseUntil;
      if ("version" in r && r.version !== version && this.doc.version === version && this.editable && !this.saving && !this.flight)
        await this.reconcile();
      else this.changed();
    } catch (e) {
      if (!this.active) return;
      if (reason(e) === "editor_stale" || (e instanceof ApiError && e.failure && [401, 403, 404].includes(e.failure.status)))
        this.failure(e);
      else if (!this.working && !this.saving) {
        this.failure(e);
        this.renewError = this.error;
      }
    }
  }
  edit(id: string, value: string | null) {
    if (!this.editable) return;
    const p = this.doc!.parts.find((part) => part.questions.some((q) => q.id === id && !q.excluded));
    if (!p || mode(p) === "files") return;
    this.local[id] = value;
    clearTimeout(this.timer);
    if (!this.failed) this.timer = setTimeout(() => void this.flush(), 650);
    this.changed();
  }
  private async reconcile() {
    const old = this.doc!;
    const r = await this.send({ operation: "read", token: this.token });
    if (this.doc !== old || this.locked || (!this.saving && this.flight)) return;
    this.accept(r);
    if (this.locked) return;
    this.save = undefined;
    this.failed = false;
    this.rebase(old, [...this.unresolved, ...this.conflicts]);
    this.changed();
  }
  /** Drop local answers that are saved or no longer answerable; ask about those the server changed since `old`. */
  private rebase(old: Editor, pending: string[]) {
    const d = this.doc!;
    this.conflicts = [];
    for (const id of Object.keys(this.local)) {
      if (!answerable(d, id) || (d.answers[id] ?? null) === this.local[id]) delete this.local[id];
      else if (pending.includes(id) || (old.answers[id] ?? null) !== (d.answers[id] ?? null)) this.conflicts.push(id);
    }
    this.unresolved = new Set(this.conflicts);
  }
  resolve(keep: boolean) {
    const id = this.conflicts.shift();
    if (id) this.unresolved.delete(id);
    if (id && !keep) delete this.local[id];
    this.changed();
    if (!this.conflicts.length) void this.flush();
  }
  flush(): Promise<boolean> {
    if (this.flight) return this.flight;
    if (!this.active || this.locked || this.conflicts.length || this.submission) return Promise.resolve(!this.active || this.locked ? false : !this.dirty);
    if (!this.dirty) return Promise.resolve(true);
    this.flight = this.persist().finally(() => {
      this.flight = undefined;
      this.saving = false;
      if (this.active) this.changed();
    });
    return this.flight;
  }
  // Bound batches by bytes as well as count. A JSON-escaped UTF-16 unit takes at most six bytes.
  private batch() {
    let budget = 250000;
    const answers: Answers = {};
    for (const [id, value] of Object.entries(this.local).slice(0, 300)) {
      budget -= id.length + 10 + 6 * (value?.length ?? 0);
      if (budget < 0) break;
      answers[id] = value;
    }
    return answers;
  }
  private async persist() {
    clearTimeout(this.timer);
    this.saving = true;
    this.failed = false;
    this.error = "";
    this.changed();
    let refreshes = 0;
    try {
      while (this.dirty && this.active && !this.locked) {
        const d = this.doc!;
        this.save ??= {
          operation: "save",
          key: this.service.key(),
          token: this.token,
          generation: d.generation,
          version: d.version,
          answers: this.batch(),
        };
        const cmd = this.save;
        let r: Reply;
        try {
          r = await this.send(cmd);
        } catch (e) {
          if (refresh(e) && refreshes++ < 2) {
            this.save = undefined;
            await this.reconcile();
            if (this.conflicts.length || this.locked) return false;
            continue;
          }
          if (reason(e) !== "draft_conflict") throw e;
          await this.reconcile();
          if (this.doc?.version === cmd.version && this.dirty) throw e;
          if (this.conflicts.length || this.locked) return false;
          continue;
        }
        if (!("version" in r) || this.locked) return false;
        this.doc = { ...d, version: r.version, answers: { ...d.answers, ...cmd.answers } };
        for (const [id, v] of Object.entries(cmd.answers)) if (this.local[id] === v) delete this.local[id];
        this.save = undefined;
      }
      return this.active && !this.locked;
    } catch (e) {
      this.failed = true;
      this.failure(e);
      return false;
    }
  }
  private base() {
    return { key: this.service.key(), token: this.token, generation: this.doc!.generation };
  }
  private mutate(action: () => Promise<void>) {
    if (!this.editable) return Promise.resolve(false);
    const attempt = () =>
      this.run(async () => {
        // The failed save already reported its own reason.
        if (!(await this.flush())) throw new Reported();
        this.retryAction = undefined;
        try {
          await action();
        } catch (e) {
          if (reason(e) === "draft_conflict" || refresh(e)) {
            await this.reconcile();
          } else if (!refused(e)) {
            if (!this.locked && !(e instanceof Reported)) this.retryAction = attempt;
          }
          else if (!this.locked && e.failure!.status === 409 && reason(e) !== "editor_stale")
            this.accept(await this.send({ operation: "read", token: this.token }));
          throw e;
        }
      });
    return attempt();
  }
  retry() {
    return this.retryAction?.();
  }
  switchMode(partId: string, next: "files" | "text", discard: boolean) {
    let cmd: Command;
    return this.mutate(async () => {
      cmd ??= { operation: "mode", ...this.base(), partId, mode: next, discard, version: this.doc!.version };
      this.accept(await this.send(cmd));
      if (this.locked) throw new Reported();
      this.modeChanges = { ...this.modeChanges, [partId]: (this.modeChanges[partId] ?? 0) + 1 };
    });
  }
  remove(fileId: string) {
    const cmd: Command = { operation: "remove", ...this.base(), fileId };
    return this.mutate(async () => {
      await this.send(cmd);
      this.accept(await this.send({ operation: "read", token: this.token }));
    });
  }
  finish(fileId: string) {
    const cmd: Command = { operation: "finish", ...this.base(), fileId };
    return this.mutate(async () => this.accept(await this.send(cmd)));
  }
  /** `source: "scan"` marks a PDF made from this device's scanned pages; only those count toward `acceptedScans`. */
  async attach(p: Part, file: LocalFile, source: "scan" | "file" = "file") {
    if (!this.editable || !uploads(p) || this.doc!.files.filter((f) => f.partId === p.id).length >= 20) throw Error();
    const register: Command = { operation: "register", ...this.base(), partId: p.id, name: file.name, size: file.size, mime: file.mime };
    let finish: Command | undefined;
    this.uploading = file.name;
    const ok = await this.mutate(async () => {
      if (!finish) {
        const r = await this.send(register);
        if (!("url" in r)) throw Error();
        finish = { operation: "finish", ...this.base(), fileId: r.fileId };
        try {
          await this.service.upload(r.url, file, this.call.signal);
        } catch {
          // The PUT may have succeeded. Finishing confirms it before asking the student to reselect.
          if (!this.active) throw Error();
        }
      }
      const fileId = finish.operation === "finish" ? finish.fileId : "";
      this.accept(await this.send(finish));
      if (this.locked) throw new Reported();
      if (!this.doc?.files.some((f) => f.id === fileId && f.state === "complete")) throw Error();
      if (source === "scan") this.acceptedScans = { ...this.acceptedScans, [p.id]: (this.acceptedScans[p.id] ?? 0) + 1 };
    });
    this.uploading = undefined;
    if (this.active) this.changed();
    // mutate() reported the reason (or the draft closed); the capture screen must not replace it.
    if (!ok) throw new Reported();
  }
  submit() {
    if (!this.submission && (!this.editable || !this.view || review(this.view).required.length || review(this.view).pending))
      return Promise.resolve(false);
    return this.run(async () => {
      // A pending submission replays its original body; it never depends on a later save.
      if (!this.submission && !(await this.flush())) return;
      const d = this.doc!;
      this.submission ??= { operation: "submit", ...this.base(), version: d.version, scoringRevision: d.scoringRevision };
      try {
        const r = await this.send(this.submission);
        if (!("receipt" in r) || !r.receipt) throw Error();
        this.detail = r;
        this.submission = undefined;
        this.stop();
        this.doc = undefined;
        this.local = {};
      } catch (e) {
        if (refused(e)) {
          this.submission = undefined;
          if (reason(e) === "draft_conflict" || refresh(e)) await this.reconcile();
          // The work may already be submitted (another device, or a reused key): the receipt comes from trusted status.
          if (refresh(e)) await this.status();
        } else {
          // Never infer the outcome or resubmit: one trusted read may show the receipt. Otherwise keep the same key for a manual retry.
          await this.status();
          if (!this.submission) return;
        }
        throw e;
      }
    });
  }
}
