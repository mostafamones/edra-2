import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { appearance } from "./appearance.ts";

for (const key of Object.keys(process.env)) if (key.startsWith("EXPO_PUBLIC_EDRA_")) delete process.env[key];
const { default: config, STUDENT_APP_ID, STUDENT_SCHEME } = await import("../app.config.ts");

test("student identity is separate from the instructor companion", () => {
  const instructor = readFileSync(new URL("../../react-native/app.config.ts", import.meta.url), "utf8");
  assert.equal(config.name, "Edra Student");
  assert.equal(config.ios?.bundleIdentifier, STUDENT_APP_ID);
  assert.equal(config.android?.package, STUDENT_APP_ID);
  assert.equal(config.scheme, STUDENT_SCHEME);
  assert.ok(!instructor.includes(STUDENT_APP_ID));
  assert.ok(!instructor.includes(`"${STUDENT_SCHEME}"`));
  assert.notEqual(config.slug, "edra-instructor");
});

test("config carries no embedded environment values", () => {
  assert.equal(config.extra, undefined);
  assert.equal(config.ios?.infoPlist, undefined);
});

test("bootstrap appearances are light and true black", () => {
  assert.equal(appearance("dark").background, "#000000");
  assert.equal(appearance("light").background, "#FFFFFF");
  assert.equal(appearance(null).background, "#FFFFFF");
});
