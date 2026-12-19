// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

import { uploadToSignedUrl } from "@/modules/assignments/browser";

const fake = vi.hoisted(() => ({ origin: "", rpc: vi.fn() }));
vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({ publicEnv: { get supabaseUrl() { return fake.origin; } } }));
vi.mock("@/lib/supabase/authority", () => {
  const caller = { userId: "student", db: { rpc: fake.rpc } };
  return { cookieAuthority: async () => caller, bearerAuthority: async (token: string) => token === "aaa.bbb.ccc" ? caller : null };
});

const assignment = await import("@/modules/assignments/server");
const exam = await import("@/modules/exams/uploads/server");
const { commands } = await import("./work");
const { uploads } = await import("./exam-uploads");

const id = (suffix: string) => `00000000-0000-4000-8000-0000000000${suffix}`;
const academyId = id("01"), workId = id("02"), recordId = id("03"), partId = id("04"), fileId = id("05"), key = id("06");
const path = `${academyId}/${workId}/${recordId}/${fileId}`;
const bucket = "/storage/v1/object/assignment-work";
const signed = `/storage/v1/object/upload/sign/assignment-work/${path}`;
const mime = "image/png";
const name = "synthetic-answer.png";
const timestamp = "2026-12-16T10:00:00Z";
let stored: Buffer | null = null;
let attestation: unknown;
let png: Buffer;

async function receive(request: IncomingMessage, response: ServerResponse) {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "PUT, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "content-type, x-upsert");
  if (request.method === "OPTIONS") return response.writeHead(204).end();
  const url = new URL(request.url ?? "/", fake.origin);
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const bytes = Buffer.concat(chunks);
  const json = (data: unknown, status = 200) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(data));
  if (request.method === "POST" && url.pathname === signed) {
    return json({ url: `${signed.replace("/storage/v1", "")}?token=fixture` });
  }
  if (request.method === "PUT" && url.pathname === signed && url.searchParams.get("token") === "fixture" && request.headers["x-upsert"] === "false") {
    if (stored) return json({ message: "Already stored" }, 409);
    const type = request.headers["content-type"] ?? "";
    if (type.startsWith("multipart/form-data")) {
      const body = await new Request(url, { method: "POST", headers: { "content-type": type }, body: new Uint8Array(bytes) }).formData();
      const file = body.get("");
      if (!file || typeof file === "string" || file.type !== mime) return json({ message: "Missing file" }, 400);
      stored = Buffer.from(await file.arrayBuffer());
    } else if (type === mime) stored = bytes;
    else return json({ message: "Invalid content type" }, 400);
    return json({ Key: `assignment-work/${path}` });
  }
  if (request.method === "GET" && url.pathname === `${bucket}/${path}` && stored) return response.writeHead(200, { "Content-Type": mime }).end(stored);
  if (request.method === "POST" && /^\/rest\/v1\/rpc\/attest_(assignment|exam)_upload$/.test(url.pathname)) {
    attestation = { rpc: url.pathname.split("/").at(-1), input: JSON.parse(bytes.toString()) };
    return json(null);
  }
  if (request.method === "DELETE" && url.pathname === bucket && JSON.parse(bytes.toString()).prefixes?.includes(path)) {
    stored = null;
    return json([]);
  }
  return json({ message: "Not found" }, 404);
}

const storage = createServer((request, response) => void receive(request, response).catch(() => response.writeHead(500).end()));
beforeAll(async () => {
  png = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#2864a0" } }).png().toBuffer();
  await new Promise<void>((resolve) => storage.listen(0, "127.0.0.1", resolve));
  const address = storage.address();
  if (!address || typeof address === "string") throw new Error("Missing test Storage address");
  fake.origin = `http://127.0.0.1:${address.port}`;
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fake-service-role");
});
afterEach(() => { stored = null; attestation = undefined; fake.rpc.mockReset(); });
afterAll(async () => {
  await new Promise<void>((resolve) => storage.close(() => resolve()));
  vi.unstubAllEnvs();
});

function simulateRpc(kind: "assignment" | "exam", size: number) {
  let state: "pending" | "complete" | "removed" = "pending";
  const file = { id: fileId, partId, name, size, mime, path };
  const examFile = () => ({ ...file, part_id: partId, created_at: timestamp, state });
  const document = () => ({ recordId, generation: 1, version: 0, answers: {}, leaseUntil: timestamp, scoringRevision: 1, parts: [], files: [{ ...file, state }] });
  fake.rpc.mockImplementation(async (rpc: string, args: { p_input?: { operation: string }; p_completed?: string[] } = {}) => {
    const ok = (data: unknown) => ({ data, error: null });
    if (rpc === "consume_api_quota") return ok({ allowed: true });
    if (rpc === "is_staff_account") return ok(false);
    if (rpc === "list_my_student_academies") return ok([{ id: academyId, name: "Fixture", slug: "fixture", access: "active", icon: "atom", participationType: "online_only" }]);
    if (rpc === "assignment_file_cleanup" || rpc === "exam_upload_cleanup") return ok(state === "removed" && !args.p_completed?.length ? [{ id: fileId, path }] : []);
    switch (args.p_input?.operation) {
      case "register": return ok(kind === "assignment" ? { fileId, path } : { outcome: "ok", file_id: fileId, path });
      case "read": return ok(document());
      case "list": return ok({ outcome: "ok", files: [examFile()] });
      case "finish": {
        if (!attestation) throw new Error("Cannot attach unattested bytes");
        state = "complete";
        return ok({ outcome: "ok", file: examFile() });
      }
      case "remove": state = "removed"; return ok({ outcome: "ok", file_id: fileId });
      default: throw new Error(`Unexpected RPC: ${rpc}`);
    }
  });
  return () => state;
}

it.each([
  ["assignment", "web"], ["assignment", "bearer"], ["exam", "web"], ["exam", "bearer"],
] as const)("%s over %s checks stored bytes before attaching", async (kind, channel) => {
  const isAssignment = kind === "assignment";
  const token = isAssignment ? id("07") : "a".repeat(64);
  const base = { token, generation: 1 };
  const target = isAssignment ? { academyId, assignmentId: workId } : { academyId, examId: workId };
  const api = (body: object) => {
    const suffix = isAssignment ? `assignments/${workId}/commands` : `exams/${workId}/uploads`;
    const request = new Request(`https://edra.test/api/v1/student/academies/${academyId}/${suffix}`, {
      method: "POST", headers: { authorization: "Bearer aaa.bbb.ccc", "content-type": "application/json" }, body: JSON.stringify(body),
    });
    return isAssignment ? commands.POST(request, { academyId, assignmentId: workId }) : uploads.POST(request, { academyId, examId: workId });
  };
  for (const scenario of ["valid", "corrupt", "wrong-size"] as const) {
    const bytes = new Uint8Array(png);
    if (scenario === "corrupt") bytes[29] ^= 1;
    stored = null;
    attestation = undefined;
    const size = scenario === "wrong-size" ? bytes.length + 1 : bytes.length;
    const state = simulateRpc(kind, size);
    const register = { ...base, key, partId, name, mime, size };
    const finish = { ...base, fileId };
    const started = channel === "bearer"
      ? await api({ ...register, operation: "register" }).then((response) => response.json())
      : await (isAssignment ? assignment.startWorkUpload({ ...register, ...target, operation: "register" }) : exam.startExamUpload({ ...register, ...target }))
        .then((result) => result.ok ? result.data : result);
    expect(started).toMatchObject({ fileId, url: `${fake.origin}${signed}?token=fixture` });
    if (channel === "web") expect(await uploadToSignedUrl(started.url, new File([bytes], name), mime, () => {})).toBe(true);
    else expect((await fetch(started.url, { method: "PUT", headers: { "content-type": mime, "x-upsert": "false" }, body: bytes })).ok).toBe(true);
    expect(stored).toEqual(Buffer.from(bytes));
    const result = channel === "bearer"
      ? await api({ ...finish, ...(isAssignment && { key }), operation: "finish" }).then(async (response) => ({ ok: response.ok, body: await response.json() }))
      : await (isAssignment ? assignment.finishWorkUpload({ ...finish, ...target, key, operation: "finish" }) : exam.finishExamUpload({ ...finish, ...target }));
    expect(result.ok, scenario).toBe(scenario === "valid");
    expect(JSON.stringify(result)).not.toContain(path);
    if (scenario !== "valid") {
      expect(JSON.stringify(result)).toContain("unsupported_file");
      expect(state()).toBe("removed");
      expect(attestation).toBeUndefined();
      expect(stored).toBeNull();
    } else {
      const value = "body" in result ? result.body : result.ok ? result.data : null;
      const attached = isAssignment ? value?.files?.[0] : value?.file;
      expect(attached).toMatchObject({ id: fileId, state: "complete" });
      expect(state()).toBe("complete");
      expect(attestation).toEqual({ rpc: `attest_${kind}_upload`, input: { p_file_id: fileId, p_size: bytes.length, p_mime: mime, p_sha256: createHash("sha256").update(bytes).digest("hex") } });
      expect(stored).toEqual(Buffer.from(bytes));
    }
  }
});
