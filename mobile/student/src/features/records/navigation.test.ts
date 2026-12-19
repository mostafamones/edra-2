import assert from "node:assert/strict";
import { test } from "node:test";

import type { ConnectedAcademy } from "../../api/academies.ts";
import { AccountScope } from "../../core/scope.ts";
import { canFollowRecordsLink, canOpenRecords } from "./navigation.ts";

const academy = (id: string, access: ConnectedAcademy["access"]): ConnectedAcademy => ({
  id, access, name: id, slug: null, participationType: "in_person",
});

test("records remain available during suspension while protected destinations require active academy access", () => {
  const scope = new AccountScope("student");
  const context = {
    scope,
    academies: [academy("active", "active"), academy("suspended", "suspended"), academy("closed", "no_current_year")],
  };
  assert.ok(canOpenRecords(context, null));
  assert.ok(canOpenRecords(context, "suspended"));
  assert.ok(!canOpenRecords(context, "closed"));
  assert.ok(!canOpenRecords(context, "disconnected"));
  assert.ok(!canOpenRecords({ scope, academies: [academy("closed", "no_current_year")] }, null));
  assert.ok(canFollowRecordsLink(context, "active"));
  assert.ok(!canFollowRecordsLink(context, "suspended"));
  assert.ok(!canFollowRecordsLink(context, "disconnected"));
  scope.end();
  assert.ok(!canOpenRecords(context, null));
  assert.ok(!canFollowRecordsLink(context, "active"));
});

test("Attendance needs a current in-person record even when Results remains available", () => {
  const scope = new AccountScope("student");
  const online = { ...academy("online", "active"), participationType: "online_only" as const };
  const context = { scope, academies: [online, academy("closed", "no_current_year")] };
  assert.ok(canOpenRecords(context, null));
  assert.ok(!canOpenRecords(context, null, "attendance"));
  const mixed = { scope, academies: [online, academy("local", "suspended")] };
  assert.ok(canOpenRecords(mixed, null, "attendance"));
  assert.ok(!canOpenRecords(mixed, "online", "attendance"));
});
