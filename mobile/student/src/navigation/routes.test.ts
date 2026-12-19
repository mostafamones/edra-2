import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEVELOPMENT_ROUTES,
  MAX_PROBE_DEPTH,
  initialRoute,
  nextProbe,
  registeredRoutes,
  routeForIntake,
} from "./routes.ts";

test("production launches the bootstrap and registers only the account flows above it", () => {
  assert.equal(initialRoute(false), "Bootstrap");
  assert.deepEqual(registeredRoutes(false), ["Bootstrap", "CreateAccount", "RecoverPassword", "ScanInvitation", "StudentId", "Profile"]);
  for (const route of DEVELOPMENT_ROUTES) assert.ok(!registeredRoutes(false).includes(route));
});

test("development opens the developer hub with every route registered", () => {
  assert.equal(initialRoute(true), "DevHub");
  assert.ok(registeredRoutes(true).includes("Bootstrap"));
  for (const route of DEVELOPMENT_ROUTES) assert.ok(registeredRoutes(true).includes(route));
});

test("intake routing never navigates in production; development opens the inspector only from the hub", () => {
  const invitation = { type: "invitation", invitation: { kind: "student", token: "t", receivedAt: 1 }, sequence: 1 } as const;
  assert.equal(routeForIntake(invitation, false), null);
  assert.deepEqual(routeForIntake(invitation, true), { name: "DevInvitation" });
  assert.deepEqual(routeForIntake({ type: "invalidInvitation", sequence: 2 }, true), { name: "DevInvitation" });
  assert.deepEqual(routeForIntake(invitation, true, "DevHub"), { name: "DevInvitation" });
  assert.equal(routeForIntake(invitation, true, "ScanInvitation"), null);
  assert.equal(routeForIntake(invitation, true, "Bootstrap"), null);
  assert.equal(routeForIntake(invitation, false, "DevHub"), null);
});

test("the route probe stops at its depth limit", () => {
  assert.deepEqual(nextProbe(1), { name: "DevRouteProbe", params: { depth: 2 } });
  assert.equal(nextProbe(MAX_PROBE_DEPTH), null);
});
