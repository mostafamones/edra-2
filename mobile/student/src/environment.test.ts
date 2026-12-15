import assert from "node:assert/strict";
import { test } from "node:test";

import {
  API_ORIGIN_KEY,
  PUBLISHABLE_KEY_KEY,
  SUPABASE_URL_KEY,
  assertEnvironment,
  isPrivilegedKey,
  validateEnvironment,
} from "./environment.ts";

const complete = {
  [SUPABASE_URL_KEY]: "https://project-ref.supabase.co",
  [PUBLISHABLE_KEY_KEY]: "sb_publishable_example",
  [API_ORIGIN_KEY]: "https://api.example.com",
};

const jwt = (payload: object) =>
  ["e30", Buffer.from(JSON.stringify(payload)).toString("base64url"), "signature"].join(".");

test("no public values launches unconfigured", () => {
  assert.deepEqual(validateEnvironment({}), { status: "unconfigured" });
  assert.deepEqual(validateEnvironment({ [SUPABASE_URL_KEY]: "  " }), { status: "unconfigured" });
});

test("complete https values are configured and trimmed", () => {
  const result = validateEnvironment({ ...complete, [API_ORIGIN_KEY]: " https://api.example.com/base " });
  assert.deepEqual(result, {
    status: "configured",
    configuration: {
      supabaseUrl: "https://project-ref.supabase.co",
      publishableKey: "sb_publishable_example",
      apiOrigin: "https://api.example.com/base",
    },
  });
});

test("partial configuration names every missing value", () => {
  const result = validateEnvironment({ [SUPABASE_URL_KEY]: complete[SUPABASE_URL_KEY] });
  assert.equal(result.status, "invalid");
  assert.ok(result.status === "invalid" && result.issues.length === 2);
});

test("http and malformed URLs are rejected", () => {
  const result = validateEnvironment({ ...complete, [SUPABASE_URL_KEY]: "http://project.supabase.co", [API_ORIGIN_KEY]: "api" });
  assert.deepEqual(result.status === "invalid" && result.issues, [
    `${SUPABASE_URL_KEY} must use https`,
    `${API_ORIGIN_KEY} is not a valid URL`,
  ]);
});

test("public endpoints reject invalid ports, credentials, query strings and fragments", () => {
  for (const field of [SUPABASE_URL_KEY, API_ORIGIN_KEY]) {
    for (const url of ["https://host:999999", "https://user:pass@host", "https://host?key=value", "https://host/#frag"]) {
      assert.equal(validateEnvironment({ ...complete, [field]: url }).status, "invalid");
    }
  }
});

test("secret and service-role keys are rejected", () => {
  assert.equal(isPrivilegedKey("sb_secret_abc"), true);
  assert.equal(isPrivilegedKey("SB_SECRET_abc"), true);
  assert.equal(isPrivilegedKey(jwt({ role: "service_role" })), true);
  assert.equal(isPrivilegedKey(jwt({ role: "anon" })), false);
  assert.equal(isPrivilegedKey("sb_publishable_abc"), false);
  assert.equal(isPrivilegedKey("not.a.jwt"), false);
  assert.equal(validateEnvironment({ ...complete, [PUBLISHABLE_KEY_KEY]: "sb_secret_abc" }).status, "invalid");
});

test("assertEnvironment throws on invalid values only", () => {
  assert.deepEqual(assertEnvironment({}), { status: "unconfigured" });
  assert.throws(() => assertEnvironment({ [API_ORIGIN_KEY]: "http://x" }), /Invalid Edra Student environment/);
});

test("URL parsing works without the URL class and accepts only plain origins and paths", async () => {
  const { parseHttpUrl } = await import("./environment.ts");
  assert.deepEqual(parseHttpUrl("https://Api.Example.com:8443/base"), { protocol: "https", credentials: false, host: "api.example.com" });
  assert.deepEqual(parseHttpUrl("https://[::1]"), { protocol: "https", credentials: false, host: "[::1]" });
  assert.equal(parseHttpUrl("https://u:p@host")?.credentials, true);
  for (const raw of ["https://host:0", "https://host:65536", "https://-host", "https://host/a b", "https://host\\x", "ftp://host", "https:///path", "https://host?x"]) {
    assert.equal(parseHttpUrl(raw), null, raw);
  }
});
