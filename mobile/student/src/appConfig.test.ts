import assert from "node:assert/strict";
import { test } from "node:test";

import { appearance } from "./appearance.ts";

for (const key of Object.keys(process.env)) if (key.startsWith("EXPO_PUBLIC_EDRA_")) delete process.env[key];
const { default: config, STUDENT_APP_ID, STUDENT_SCHEME } = await import("../app.config.ts");

test("student identity is separate from the instructor companion", () => {
  assert.equal(STUDENT_APP_ID, "com.mostafamones.edra.student");
  assert.equal(STUDENT_SCHEME, "edra-student");
  assert.equal(config.name, "Edra Student");
  assert.equal(config.ios?.bundleIdentifier, STUDENT_APP_ID);
  assert.equal(config.android?.package, STUDENT_APP_ID);
  assert.equal(config.scheme, STUDENT_SCHEME);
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

test("secure storage is configured without Face ID and with Android backup exclusion", () => {
  const plugin = config.plugins?.find((p) => Array.isArray(p) && p[0] === "expo-secure-store");
  assert.deepEqual(plugin, ["expo-secure-store", { faceIDPermission: false, configureAndroidBackup: true }]);
});
