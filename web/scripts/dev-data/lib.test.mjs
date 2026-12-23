import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  UsageError, authorizeUrl, checkAcademy, checkOrigin, checkParams, credentialPath, derivedKey, isUuid, loadCredential, parseOptions, parseParams, pkce,
  previewOf, removeCredential, resolveScript, saveCredential, toolCommand,
} from "./lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, "../..");

test("only the local staff app is an accepted origin", () => {
  assert.equal(checkOrigin("http://app.edra.localhost:3000"), "http://app.edra.localhost:3000");
  assert.equal(checkOrigin("http://app.edra.localhost:3002/"), "http://app.edra.localhost:3002");
  for (const origin of ["https://app.edra.localhost:3000", "http://learn.edra.localhost:3000", "http://app.edra.localhost:8080", "http://example.com:3000", "http://app.edra.localhost:3000/x"]) {
    assert.throws(() => checkOrigin(origin), UsageError, origin);
  }
});

test("an academy selector is a slug or UUID, never free text", () => {
  assert.equal(checkAcademy("code"), "code");
  assert.equal(checkAcademy("cli-a-1"), "cli-a-1");
  assert.equal(checkAcademy("e0000000-0000-4000-8000-000000000001"), "e0000000-0000-4000-8000-000000000001");
  for (const value of ["", "Code", "-code", "code/../x", "a b", "x".repeat(101), undefined]) assert.throws(() => checkAcademy(value), UsageError, String(value));
});

test("PKCE challenge is the S256 of the verifier and the authorize URL carries it", () => {
  const { verifier, challenge, state } = pkce();
  assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(challenge, createHash("sha256").update(verifier).digest("base64url"));
  const url = new URL(authorizeUrl("http://app.edra.localhost:3000", { redirectUri: "http://127.0.0.1:5000/callback", state, challenge }));
  assert.equal(url.pathname, "/auth/dev-cli");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("code_challenge"), challenge);
  assert.equal(url.searchParams.get("redirect_uri"), "http://127.0.0.1:5000/callback");
  assert.equal(url.searchParams.has("code_verifier"), false);
});

test("the credential file is private to the user and removable", () => {
  const home = mkdtempSync(join(tmpdir(), "dev-data-"));
  const path = credentialPath({ XDG_CONFIG_HOME: home });
  assert.equal(path, join(home, "edra", "dev-data-cli.json"));
  assert.equal(loadCredential(path), null);
  saveCredential(path, { origin: "http://app.edra.localhost:3000", token: "t" });
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(statSync(dirname(path)).mode & 0o077, 0);
  assert.deepEqual(loadCredential(path), { origin: "http://app.edra.localhost:3000", token: "t" });
  writeFileSync(path, "not json");
  assert.equal(loadCredential(path), null);
  removeCredential(path);
  assert.equal(loadCredential(path), null);
});

test("options and script parameters parse strictly", () => {
  const { positional, options } = parseOptions(["lesson-progress", "--apply", "--param", "state=partial", "--param", "videos=3"], {
    booleans: ["apply"], values: ["invocation"], repeated: ["param"],
  });
  assert.deepEqual(positional, ["lesson-progress"]);
  assert.deepEqual(options, { apply: true, param: ["state=partial", "videos=3"] });
  assert.deepEqual(parseParams(options.param), { state: "partial", videos: 3 });
  assert.throws(() => parseOptions(["--token", "x"], {}), UsageError);
  assert.throws(() => parseOptions(["--invocation"], { values: ["invocation"] }), UsageError);
  assert.throws(() => parseOptions(["--invocation", "a", "--invocation", "b"], { values: ["invocation"] }), UsageError);
  assert.throws(() => parseParams(["novalue"]), UsageError);
  const declared = { student: { required: true }, state: { choices: ["unopened", "partial"] }, title: { default: "T" } };
  assert.deepEqual(checkParams(declared, { student: "s", state: "partial" }), { student: "s", state: "partial", title: "T" });
  assert.throws(() => checkParams(declared, {}), /Missing script parameter "student"/);
  assert.throws(() => checkParams(declared, { student: "s", other: 1 }), /Unknown script parameter/);
  assert.throws(() => checkParams(declared, { student: "s", state: "done" }), /must be one of/);
});

test("derived keys are stable per invocation and label, and distinct otherwise", () => {
  const a = derivedKey("11111111-1111-4111-8111-111111111111", "lesson");
  assert.ok(isUuid(a));
  assert.equal(a, derivedKey("11111111-1111-4111-8111-111111111111", "lesson"));
  assert.notEqual(a, derivedKey("11111111-1111-4111-8111-111111111111", "assignment"));
  assert.notEqual(a, derivedKey("22222222-2222-4222-8222-222222222222", "lesson"));
});

test("scripts resolve by name or as a .mjs file inside web/ only", () => {
  const scriptsDir = join(HERE, "scripts");
  assert.equal(resolveScript("lesson-progress", { scriptsDir, webDir: WEB }), join(scriptsDir, "lesson-progress.mjs"));
  assert.equal(resolveScript("scripts/dev-data/scripts/lesson-progress.mjs", { scriptsDir, webDir: WEB, cwd: WEB }), join(scriptsDir, "lesson-progress.mjs"));
  assert.throws(() => resolveScript("missing-script", { scriptsDir, webDir: WEB }), UsageError);
  assert.throws(() => resolveScript("../package.json", { scriptsDir, webDir: WEB, cwd: WEB }), UsageError);
  const outside = join(mkdtempSync(join(tmpdir(), "dev-data-")), "x.mjs");
  writeFileSync(outside, "export default () => {}");
  assert.throws(() => resolveScript(outside, { scriptsDir, webDir: WEB }), UsageError);
});

test("dry runs use the preview counterpart of a write when one exists", () => {
  const catalogue = ["lesson.preview", "lesson.create", "progress.preview", "progress.set", "fixture.preview", "fixture.apply", "shared-student.preview", "shared-student.link", "marks.save", "assignment.create"].map((name) => ({ name }));
  assert.equal(previewOf("lesson.create", catalogue), "lesson.preview");
  assert.equal(previewOf("progress.set", catalogue), "progress.preview");
  assert.equal(previewOf("fixture.apply", catalogue), "fixture.preview");
  assert.equal(previewOf("shared-student.link", catalogue), "shared-student.preview");
  assert.equal(previewOf("assignment.create", catalogue), null);
  assert.equal(previewOf("marks.save", catalogue), null);
});

test("scripts may invoke only read-only existing tooling", () => {
  const [cmd, argv] = toolCommand("dev-academy", ["inspect", "--project", "abcdefghijklmnopqrst"], WEB);
  assert.equal(cmd, process.execPath);
  assert.equal(argv[0], join(WEB, "scripts/dev-academy/cli.mjs"));
  for (const action of ["create", "refresh", "reset", undefined]) assert.throws(() => toolCommand("dev-academy", action ? [action] : [], WEB), UsageError);
  assert.throws(() => toolCommand("psql", ["-c", "select 1"], WEB), UsageError);
});

test("every repository script declares a description, write flag, parameters and a run function", async () => {
  const { readdirSync } = await import("node:fs");
  for (const file of readdirSync(join(HERE, "scripts")).filter((name) => name.endsWith(".mjs"))) {
    const module = await import(join(HERE, "scripts", file));
    assert.equal(typeof module.default, "function", file);
    assert.equal(typeof module.description, "string", file);
    assert.equal(typeof module.writes, "boolean", file);
    assert.equal(typeof module.params, "object", file);
  }
});
