import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ApiError } from "../../../api/client.ts";
import { decodeRegistered, decodeUploadFiles, type ExamUploadFile, type ExamUploadsService } from "../../../api/examUploads.ts";
import type { AccountScope } from "../../../core/scope.ts";
import { fileReadiness } from "../submission.ts";
import { GRACE_MS, MAX_MS, PresentationRegistry } from "./exemption.ts";
import { AttachFailed, AttachRefused, ExamUploads, uploadFailure } from "./model.ts";

const PART = "44444444-4444-4444-8444-444444444444";
const FILE = "33333333-3333-4333-8333-333333333333";
const call = { scope: {} as AccountScope, academyId: "11111111-1111-4111-8111-111111111111", examId: "22222222-2222-4222-8222-222222222222" };
const pdf = { uri: "file:///a.pdf", name: "a.pdf", mime: "application/pdf", size: 10 };
const refused = (reason: string, status = 409) =>
  new ApiError("rejected", { failure: { status, code: "EXAM_REFUSED", message: reason, requestId: null, retryAfter: null, details: { reason } } });
const attached = (id = FILE): ExamUploadFile => ({ id, partId: PART, name: "a.pdf", mime: "application/pdf", size: 10, state: "complete", createdAt: "2026-12-16T10:00:00Z" });

function fake(overrides: Partial<ExamUploadsService> = {}) {
  const calls: string[] = [];
  let keys = 0;
  const service: ExamUploadsService = {
    list: async () => { calls.push("list"); return []; },
    register: async (_c, _f, input) => { calls.push(`register:${input.key}`); return { fileId: FILE, url: "https://storage.test/u" }; },
    upload: async () => { calls.push("upload"); },
    finish: async (_c, _f, id) => { calls.push("finish"); return attached(id); },
    remove: async (_c, _f, id) => { calls.push(`remove:${id}`); },
    newKey: () => `key-${++keys}`,
    ...overrides,
  };
  return { service, calls };
}

const fence = () => ({ token: "a".repeat(64), generation: 1 });

describe("exam uploads model", () => {
  it("rechecks written files before submission without blocking question sheets", async () => {
    const written = [{ id: PART, kind: "written_work" }] as const;
    const sheet = [{ id: PART, kind: "question_sheet" }] as const;
    let offline = false;
    const { service } = fake({ list: async () => {
      if (offline) throw new Error("offline");
      return [];
    } });
    const model = new ExamUploads({ service, call, fence });
    const check = () => fileReadiness(written, model);
    assert.equal(fileReadiness(sheet, null), "ready");
    assert.equal(fileReadiness(written, null), "unavailable");
    assert.equal(check(), "loading");
    await model.refresh();
    assert.equal(check(), "ready");
    offline = true;
    const refresh = model.refresh();
    assert.equal(check(), "loading");
    await refresh;
    assert.equal(check(), "failed");
    assert.equal(fileReadiness(sheet, model), "ready");
    offline = false;
    await model.refresh();
    assert.equal(check(), "ready");
    model.add(PART, pdf);
    assert.equal(check(), "pending");
    await model.flush();
    assert.equal(check(), "ready");
  });

  it("registers, uploads and finishes one file at a time", async () => {
    const { service, calls } = fake();
    const model = new ExamUploads({ service, call, fence });
    assert.equal(model.add(PART, pdf), null);
    assert.equal(model.pendingCount(), 1);
    assert.equal(await model.flush(), true);
    assert.deepEqual(calls, ["register:key-1", "upload", "finish"]);
    assert.deepEqual(model.rows(PART).map((r) => r.status), ["attached"]);
  });

  it("refuses unsupported, oversized and over-limit files locally", () => {
    const { service } = fake();
    const model = new ExamUploads({ service, call, fence });
    assert.equal(model.add(PART, { ...pdf, mime: "text/plain" }), "unsupported_file");
    assert.equal(model.add(PART, { ...pdf, size: 8 * 1024 * 1024 + 1 }), "validation");
  });

  it("retries a failed upload with the same register key", async () => {
    let fail = true;
    const { service, calls } = fake({ upload: async () => { calls.push("upload"); if (fail) throw new Error("offline"); } });
    const model = new ExamUploads({ service, call, fence });
    model.add(PART, pdf);
    assert.equal(await model.flush(), false);
    const [row] = model.rows(PART);
    assert.equal(row.status, "failed");
    assert.equal(row.retryable, true);
    fail = false;
    model.retry(row.id);
    assert.equal(await model.flush(), true);
    assert.deepEqual(calls.filter((c) => c.startsWith("register")), ["register:key-1", "register:key-1"]);
  });

  it("stops on a lost editor or finalization and reports it once", async () => {
    const fences: string[] = [];
    const { service } = fake({ register: async () => { throw refused("finalized"); } });
    const model = new ExamUploads({ service, call, fence, onFence: (code) => fences.push(code) });
    model.add(PART, pdf);
    model.add(PART, { ...pdf, name: "b.pdf" });
    await model.flush();
    assert.deepEqual(fences, ["finalized"]);
    assert.equal(model.add(PART, pdf), "finalized");
    assert.deepEqual(model.rows(PART).map((r) => r.status), ["failed", "queued"]);
  });

  it("keeps rejected content visible without retry and drops it on remove", async () => {
    const { service, calls } = fake({ finish: async () => { throw refused("unsupported_file"); } });
    const model = new ExamUploads({ service, call, fence });
    model.add(PART, pdf);
    await model.flush();
    const [row] = model.rows(PART);
    assert.equal(row.retryable, false);
    assert.equal(model.pendingCount(), 0, "refused content is a notice, not pending work");
    assert.equal(await model.remove(row.id), null);
    assert.equal(model.pendingCount(), 0);
    assert.ok(!calls.some((c) => c.startsWith("remove")));
  });

  it("counts incomplete server files as pending and removes them on the server", async () => {
    const { service, calls } = fake({ list: async () => [{ ...attached(), state: "pending" }] });
    const model = new ExamUploads({ service, call, fence });
    await model.refresh();
    assert.deepEqual(model.rows(PART).map((r) => r.status), ["incomplete"]);
    assert.equal(await model.flush(), false);
    assert.equal(await model.remove(FILE), null);
    assert.deepEqual(calls, [`remove:${FILE}`]);
    assert.equal(model.pendingCount(), 0);
  });

  it("maps refusals and transport errors", () => {
    assert.equal(uploadFailure(refused("file_limit")), "file_limit");
    assert.equal(uploadFailure(refused("made_up")), "unavailable");
    assert.equal(uploadFailure(new ApiError("network")), "unavailable");
    assert.equal(uploadFailure(new ApiError("cancelled")), "cancelled");
    assert.equal(uploadFailure(new ApiError("unauthenticated")), "forbidden");
  });
});

describe("recovery", () => {
  it("completes a local file whose finish response was lost and clears its scan pages", async () => {
    let lost = true;
    const { service, calls } = fake({
      finish: async (_c, _f, id) => { calls.push("finish"); if (lost) throw new ApiError("network", { outcomeUnknown: true }); return attached(id); },
      list: async () => [attached()],
    });
    const model = new ExamUploads({ service, call, fence });
    model.setPages(PART, () => ["p1"]);
    await assert.rejects(model.attach(PART, pdf, "scan"));
    assert.equal(model.pendingCount(), 1);
    await model.refresh();
    assert.equal(model.pendingCount(), 0);
    assert.deepEqual(model.rows(PART).map((r) => r.status), ["attached"]);
    assert.deepEqual(model.pages(PART), []);
    assert.equal(model.acceptedScans(PART), 1);
    lost = false;
  });

  it("retries a stored upload by finishing it without a second PUT", async () => {
    let failFinish = true;
    const { service, calls } = fake({
      upload: async () => { calls.push("upload"); },
      finish: async (_c, _f, id) => { calls.push("finish"); if (failFinish) throw new Error("offline"); return attached(id); },
    });
    const model = new ExamUploads({ service, call, fence });
    model.add(PART, pdf);
    await model.flush();
    failFinish = false;
    model.retry(model.rows(PART)[0].id);
    assert.equal(await model.flush(), true);
    assert.deepEqual(calls, ["register:key-1", "upload", "finish", "finish"]);
  });

  it("keeps changes made while a list was in flight", async () => {
    let release: (files: ExamUploadFile[]) => void = () => {};
    const other = "66666666-6666-4666-8666-666666666666";
    const { service } = fake({ list: () => new Promise((resolve) => { release = resolve; }) });
    const model = new ExamUploads({ service, call, fence });
    const loading = model.refresh();
    assert.equal(await model.remove(other), null);
    model.add(PART, pdf);
    await model.flush();
    release([{ ...attached(other) }]);
    await loading;
    assert.deepEqual(model.rows(PART).map((r) => r.id), [FILE], "a removed file is not restored and a finished one is kept");
  });

  it("restarts queued work after the editor is recovered and lets an editor_lost file retry", async () => {
    let lost = true;
    const fences: string[] = [];
    const { service, calls } = fake({
      register: async (_c, _f, input) => { calls.push(`register:${input.key}`); if (lost) throw refused("editor_lost"); return { fileId: input.key === "key-1" ? FILE : "77777777-7777-4777-8777-77777777777" + calls.length % 10, url: "https://storage.test/u" }; },
    });
    let current: ReturnType<typeof fence> | null = fence();
    const model = new ExamUploads({ service, call, fence: () => current, onFence: (code) => fences.push(code) });
    model.add(PART, pdf);
    model.add(PART, { ...pdf, name: "b.pdf" });
    await model.flush();
    assert.deepEqual(fences, ["editor_lost"]);
    assert.deepEqual(model.rows(PART).map((r) => [r.status, r.retryable]), [["failed", false], ["queued", false]]);
    assert.equal(model.pendingCount(), 2);
    current = { token: "b".repeat(64), generation: 2 };
    lost = false;
    await model.refresh();
    await model.flush();
    // Server rows (the attached second file) list before local ones.
    assert.deepEqual(model.rows(PART).map((r) => [r.status, r.retryable]), [["attached", false], ["failed", true]]);
    model.retry(model.rows(PART)[1].id);
    assert.equal(await model.flush(), true);
  });

  it("keeps a refused file visible without counting it as pending", async () => {
    const { service } = fake({ finish: async () => { throw refused("unsupported_file"); } });
    const model = new ExamUploads({ service, call, fence });
    model.add(PART, pdf);
    await model.flush();
    assert.equal(model.rows(PART).length, 1);
    assert.equal(model.pendingCount(), 0);
  });

  it("does not count refused content as pending and offers a reload after any failed list", async () => {
    let fail = false;
    const { service } = fake({
      finish: async () => { throw refused("unsupported_file"); },
      list: async () => { if (fail) throw new ApiError("network"); return []; },
    });
    const model = new ExamUploads({ service, call, fence });
    await model.refresh();
    model.add(PART, pdf);
    await model.flush();
    assert.equal(model.pendingCount(), 0, "the refused file is a notice, not pending work");
    fail = true;
    await model.refresh();
    assert.equal(model.loaded, true);
    assert.equal(model.loadError, "unavailable");
    fail = false;
    await model.refresh();
    assert.equal(model.loadError, null);
  });
});

describe("scanned pages", () => {
  it("survive remounts in the model and leave only when that scan attaches, including through Retry", async () => {
    let fail = true;
    const { service } = fake({ upload: async () => { if (fail) throw new Error("offline"); } });
    const model = new ExamUploads({ service, call, fence });
    model.setPages(PART, () => ["p1", "p2"]);
    // A remounted panel reads the same pages back from the model.
    assert.deepEqual(model.pages(PART), ["p1", "p2"]);
    assert.deepEqual(model.pages("other-part"), []);
    await assert.rejects(model.attach(PART, pdf, "scan"), AttachFailed);
    assert.deepEqual(model.pages(PART), ["p1", "p2"], "a failed scan keeps its pages");
    assert.equal(model.acceptedScans(PART), 0);
    // A page added after the failure is not part of that scan.
    model.setPages(PART, (pages) => [...pages, "p3"]);
    fail = false;
    model.retry(model.rows(PART)[0].id);
    await model.flush();
    assert.deepEqual(model.pages(PART), ["p3"], "the retried scan removes exactly its own pages");
    assert.equal(model.acceptedScans(PART), 1);
  });

  it("resolves an attached scan, keeps pages for plain files and reports local refusals", async () => {
    const { service } = fake();
    const model = new ExamUploads({ service, call, fence });
    model.setPages(PART, () => ["p1"]);
    await model.attach(PART, pdf, "file");
    assert.deepEqual(model.pages(PART), ["p1"], "a picked file never clears scans");
    assert.equal(model.acceptedScans(PART), 0);
    await model.attach(PART, pdf, "scan");
    assert.deepEqual(model.pages(PART), []);
    assert.equal(model.acceptedScans(PART), 1);
    await assert.rejects(model.attach(PART, { ...pdf, mime: "text/plain" }, "file"), AttachRefused);
  });
});

describe("exam upload decoders", () => {
  it("validates files and signed URLs", () => {
    const files = decodeUploadFiles({ files: [{ id: FILE, partId: PART, name: "a.pdf", mime: "application/pdf", size: 10, state: "pending", createdAt: "2026-12-16T10:00:00Z" }] });
    assert.equal(files[0].state, "pending");
    assert.throws(() => decodeUploadFiles({ files: [{ ...files[0], mime: "text/plain" }] }));
    assert.throws(() => decodeRegistered({ fileId: FILE, url: "http://storage.test/u" }, null));
    assert.throws(() => decodeRegistered({ fileId: FILE, url: "https://evil.test/u" }, "https://storage.test"));
    assert.equal(decodeRegistered({ fileId: FILE, url: "https://storage.test/u" }, "https://storage.test").fileId, FILE);
  });
});

describe("picker presentation exemption", () => {
  it("covers an open picker and a grace window, bounded by a maximum", () => {
    let now = 1_000;
    const registry = new PresentationRegistry(() => now);
    const end = registry.begin("documents");
    now += 5_000;
    assert.equal(registry.covers(now), true);
    end();
    assert.equal(registry.covers(now + GRACE_MS - 1), true);
    assert.equal(registry.covers(now + GRACE_MS), false);
    assert.equal(registry.covers(500), false);
    const stuck = registry.begin("camera");
    assert.equal(registry.covers(now + MAX_MS - 1), true);
    assert.equal(registry.covers(now + MAX_MS), false);
    stuck();
    stuck();
  });
});
