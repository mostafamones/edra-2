import { beforeEach, describe, expect, it, vi } from "vitest";

const caller = vi.hoisted(() => ({ rpc: vi.fn(), signedIn: true }));
const admin = vi.hoisted(() => ({ rpc: vi.fn(), createSignedUploadUrl: vi.fn(), download: vi.fn(), remove: vi.fn(), createSignedUrl: vi.fn() }));
const detected = vi.hoisted(() => ({ type: "application/pdf" as string | null }));
vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({ publicEnv: { supabaseUrl: "https://project.supabase.test" } }));
vi.mock("@/lib/supabase/authority", () => ({ cookieAuthority: vi.fn(async () => caller.signedIn ? { userId: "u", db: { rpc: caller.rpc } } : null) }));
vi.mock("@/lib/supabase/membership", () => ({ academyMember: vi.fn(async () => caller.signedIn ? { userId: "u", role: "teacher", db: { rpc: caller.rpc } } : null) }));
vi.mock("@/modules/assignments/work-files.server", () => ({
  WORK_FILE_MAX_BYTES: 8 * 1024 * 1024,
  detectWorkFile: vi.fn(async () => detected.type),
  sameWorkFileType: (a: string, b: string) => a === b,
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ rpc: admin.rpc, storage: { from: () => ({
    createSignedUploadUrl: admin.createSignedUploadUrl, download: admin.download, remove: admin.remove, createSignedUrl: admin.createSignedUrl,
  }) } }),
}));

const { finishExamUpload, listExamUploads, removeExamUpload, signExamReceivedFile, startExamUpload } = await import("./data");

const academyId = "11111111-1111-4111-8111-111111111111";
const examId = "22222222-2222-4222-8222-222222222222";
const fileId = "33333333-3333-4333-8333-333333333333";
const partId = "44444444-4444-4444-8444-444444444444";
const key = "55555555-5555-4555-8555-555555555555";
const token = "a".repeat(64);
const editor = { academyId, examId, token, generation: 2 };
const path = `${academyId}/exams/${examId}/rec/obj`;
const row = (state: "pending" | "complete") => ({ id: fileId, part_id: partId, name: "work.pdf", mime: "application/pdf", size: 4, state,
  created_at: "2026-12-16T10:00:00Z" });

function database(responses: Record<string, unknown>) {
  caller.rpc.mockImplementation(async (name: string, args: { p_input?: { operation?: string } }) => {
    const op = name === "exam_upload_command" ? args.p_input?.operation : name;
    const value = responses[op ?? name];
    return value instanceof Error ? { data: null, error: { code: "P0001", message: value.message } } : { data: value ?? null, error: null };
  });
}
const ops = () => caller.rpc.mock.calls.filter(([name]) => name === "exam_upload_command").map(([, args]) => args.p_input.operation);

beforeEach(() => {
  caller.signedIn = true;
  for (const mock of [caller.rpc, admin.rpc, admin.createSignedUploadUrl, admin.download, admin.remove, admin.createSignedUrl]) mock.mockReset();
  detected.type = "application/pdf";
  admin.rpc.mockResolvedValue({ data: null, error: null });
  admin.remove.mockResolvedValue({ data: [], error: null });
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
});

describe("exam uploads", () => {
  it("refuses signed-out callers and malformed fences before any database call", async () => {
    caller.signedIn = false;
    expect(await listExamUploads(editor)).toMatchObject({ ok: false, code: "forbidden" });
    caller.signedIn = true;
    expect(await listExamUploads({ ...editor, token: "short" })).toMatchObject({ ok: false, code: "validation" });
    expect(await listExamUploads({ ...editor, path })).toMatchObject({ ok: false, code: "validation" });
    expect(await startExamUpload({ ...editor, key, partId, name: "x.exe", mime: "application/x-msdownload", size: 4 })).toMatchObject({ code: "validation" });
    expect(await startExamUpload({ ...editor, key, partId, name: "big.pdf", mime: "application/pdf", size: 8 * 1024 * 1024 + 1 })).toMatchObject({ code: "validation" });
    expect(caller.rpc).not.toHaveBeenCalled();
  });

  it("lists files without storage paths and maps fenced outcomes", async () => {
    database({ list: { outcome: "ok", files: [{ ...row("pending"), path }] } });
    const listed = await listExamUploads(editor);
    expect(listed).toEqual({ ok: true, data: { files: [{ id: fileId, partId, name: "work.pdf", mime: "application/pdf", size: 4, state: "pending",
      createdAt: "2026-12-16T10:00:00Z" }] } });
    expect(JSON.stringify(listed)).not.toContain("exams/");
    database({ list: { outcome: "finalized" } });
    expect(await listExamUploads(editor)).toMatchObject({ ok: false, code: "finalized" });
    database({ list: { outcome: "editor_lost", reason: "replaced" } });
    expect(await listExamUploads(editor)).toMatchObject({ ok: false, code: "editor_lost" });
    database({ list: new Error("throttled") });
    expect(await listExamUploads(editor)).toMatchObject({ ok: false, code: "throttled", retryAfter: 60 });
    database({ list: new Error("something_internal") });
    expect(await listExamUploads(editor)).toMatchObject({ ok: false, code: "unavailable" });
  });

  it("registers then signs a one-time URL for the server-chosen path only", async () => {
    database({ register: { outcome: "ok", file_id: fileId, path } });
    admin.createSignedUploadUrl.mockResolvedValue({ data: { signedUrl: "https://upload.test/once" }, error: null });
    expect(await startExamUpload({ ...editor, key, partId, name: " work.pdf ", mime: "application/pdf", size: 4 }))
      .toEqual({ ok: true, data: { fileId, url: "https://upload.test/once" } });
    expect(admin.createSignedUploadUrl).toHaveBeenCalledWith(path);
    database({ register: new Error("file_limit") });
    expect(await startExamUpload({ ...editor, key, partId, name: "work.pdf", mime: "application/pdf", size: 4 })).toMatchObject({ code: "file_limit" });
  });

  it("attests checked bytes before the fenced finish attaches them", async () => {
    database({ list: { outcome: "ok", files: [{ ...row("pending"), path }] }, finish: { outcome: "ok", file: row("complete") } });
    admin.download.mockResolvedValue({ data: new Blob([new Uint8Array([37, 80, 68, 70])]), error: null });
    const result = await finishExamUpload({ ...editor, fileId });
    expect(result).toMatchObject({ ok: true, data: { file: { id: fileId, state: "complete" } } });
    expect(admin.download).toHaveBeenCalledWith(path);
    expect(admin.rpc).toHaveBeenCalledWith("attest_exam_upload", expect.objectContaining({ p_file_id: fileId, p_size: 4, p_mime: "application/pdf" }));
    expect(ops()).toEqual(["list", "finish"]);
  });

  it("removes and deletes bytes whose real type does not match", async () => {
    detected.type = "image/png";
    database({ list: { outcome: "ok", files: [{ ...row("pending"), path }] }, remove: { outcome: "ok", file_id: fileId },
      exam_upload_cleanup: [{ id: fileId, path }] });
    admin.download.mockResolvedValue({ data: new Blob([new Uint8Array([1, 2, 3, 4])]), error: null });
    expect(await finishExamUpload({ ...editor, fileId })).toMatchObject({ ok: false, code: "unsupported_file" });
    expect(admin.rpc).not.toHaveBeenCalledWith("attest_exam_upload", expect.anything());
    expect(ops()).toEqual(["list", "remove"]);
    expect(admin.remove).toHaveBeenCalledWith([path]);
  });

  it("rejects a size mismatch and replays an attached file without downloading", async () => {
    database({ list: { outcome: "ok", files: [{ ...row("pending"), path }] } });
    admin.download.mockResolvedValue({ data: new Blob([new Uint8Array([1, 2, 3])]), error: null });
    expect(await finishExamUpload({ ...editor, fileId })).toMatchObject({ code: "unsupported_file" });
    admin.download.mockReset();
    database({ list: { outcome: "ok", files: [{ ...row("complete"), path }] }, finish: { outcome: "ok", file: row("complete") } });
    expect(await finishExamUpload({ ...editor, fileId })).toMatchObject({ ok: true });
    expect(admin.download).not.toHaveBeenCalled();
    database({ list: { outcome: "ok", files: [] } });
    expect(await finishExamUpload({ ...editor, fileId })).toMatchObject({ code: "file_unavailable" });
  });

  it("removes then cleans up reserved objects", async () => {
    database({ remove: { outcome: "ok", file_id: fileId }, exam_upload_cleanup: [] });
    expect(await removeExamUpload({ ...editor, fileId })).toEqual({ ok: true, data: { fileId } });
    expect(caller.rpc).toHaveBeenCalledWith("exam_upload_cleanup", { p_academy_id: academyId, p_exam_id: examId, p_completed: [] });
  });

  it("signs accepted files for staff for 60 seconds, downloading non-previewable types", async () => {
    database({ authorize_exam_received_file: { path, name: "photo.heic", mime: "image/heic" } });
    admin.createSignedUrl.mockResolvedValue({ data: { signedUrl: "https://files.test/signed" }, error: null });
    const result = await signExamReceivedFile({ academyId, fileId });
    expect(result).toMatchObject({ ok: true, data: { url: "https://files.test/signed", name: "photo.heic" } });
    expect(admin.createSignedUrl).toHaveBeenCalledWith(path, 60, { download: "photo.heic" });
    database({ authorize_exam_received_file: new Error("not_found") });
    expect(await signExamReceivedFile({ academyId, fileId })).toMatchObject({ ok: false, code: "not_found" });
  });
});
