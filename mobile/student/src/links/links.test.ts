import assert from "node:assert/strict";
import { test } from "node:test";

import type { SecureItems } from "../auth/secureStorage.ts";
import { parseDeepLink, redactToken } from "./deepLinks.ts";
import { LinkIntake, type LinkSource } from "./intake.ts";
import { PENDING_INVITATION_KEY, PENDING_INVITATION_TTL_MS, PendingInvitationStore } from "./pendingInvitation.ts";

const TOKEN = "A".repeat(20) + "_-" + "b".repeat(21);
const OTHER = "Z".repeat(43);
const options = { scheme: "edra-student", trustedHosts: ["learn.edra.example"] };

test("custom scheme invitations parse in both host forms", () => {
  for (const url of [
    `edra-student://invite/student/${TOKEN}`,
    `edra-student:///invite/student/${TOKEN}`,
    `EDRA-STUDENT://invite/student/${TOKEN}/?utm=x#f`,
  ]) {
    assert.deepEqual(parseDeepLink(url, options), { ok: true, link: { type: "invitation", invitation: { kind: "student", token: TOKEN } } }, url);
  }
  assert.deepEqual(parseDeepLink(`edra-student://invite/booking/${TOKEN}/join`, options), {
    ok: true,
    link: { type: "invitation", invitation: { kind: "booking", token: TOKEN } },
  });
  assert.equal(parseDeepLink(`edra-student://invite/booking/${TOKEN}`, options).ok, true);
});

test("https invitations are accepted only from trusted hosts", () => {
  assert.equal(parseDeepLink(`https://learn.edra.example/invite/student/${TOKEN}`, options).ok, true);
  assert.equal(parseDeepLink(`https://LEARN.edra.example:443/invite/student/${TOKEN}`, options).ok, true);
  for (const url of [
    `https://evil.example/invite/student/${TOKEN}`,
    `https://learn.edra.example.evil.example/invite/student/${TOKEN}`,
    `https://user@learn.edra.example/invite/student/${TOKEN}`,
    `http://learn.edra.example/invite/student/${TOKEN}`,
    `https://learn.edra.example:8443/invite/student/${TOKEN}`,
  ]) {
    assert.deepEqual(parseDeepLink(url, options), { ok: false, reason: "unsupported" }, url);
  }
  assert.equal(parseDeepLink(`https://learn.edra.example/invite/student/${TOKEN}`, { scheme: "edra-student" }).ok, false);
});

test("malformed invitation tokens are invalid; unrelated links are unsupported", () => {
  for (const url of [
    "edra-student://invite/student/short",
    `edra-student://invite/student/${TOKEN}x`,
    `edra-student://invite/student/${TOKEN.slice(1)}%2F`,
    "edra-student://invite/student",
  ]) {
    assert.deepEqual(parseDeepLink(url, options), { ok: false, reason: "invalid" }, url);
  }
  for (const url of [
    "edra-student://expo-development-client/?url=http%3A%2F%2F10.0.0.1%3A8081",
    "edra-rn://invite/student/" + TOKEN,
    "javascript:alert(1)",
    `edra-student://invite/staff/${TOKEN}`,
    `edra-student://invite/student/${TOKEN}/join`,
    `edra-student://invite/booking/${TOKEN}/join/extra`,
    `edra-student://invite/student/${TOKEN} `,
    `edra-student://invite/student/%E0%A4%A`,
    "edra-student://" + "a".repeat(3000),
    "",
  ]) {
    assert.deepEqual(parseDeepLink(url, options), { ok: false, reason: "unsupported" }, url);
  }
  assert.equal(parseDeepLink(42, options).ok, false);
});

test("redaction keeps tokens out of displays", () => {
  assert.equal(redactToken(TOKEN), "AAAA…(43)");
});

function memoryItems(): SecureItems & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItemAsync: async (k) => map.get(k) ?? null,
    setItemAsync: async (k, v) => void map.set(k, v),
    deleteItemAsync: async (k) => void map.delete(k),
  };
}

test("pending invitations persist, replace earlier ones and expire", async () => {
  let now = 1_000;
  const items = memoryItems();
  const store = new PendingInvitationStore(items, () => now);
  assert.equal(await store.read(), null);
  await store.save({ kind: "student", token: TOKEN });
  await store.save({ kind: "booking", token: OTHER });
  assert.deepEqual(await new PendingInvitationStore(items, () => now).read(), { kind: "booking", token: OTHER, receivedAt: 1_000 });
  now += PENDING_INVITATION_TTL_MS + 1;
  assert.equal(await store.read(), null);
  assert.equal(items.map.has(PENDING_INVITATION_KEY), false);
});

test("corrupt or tampered pending invitations are discarded", async () => {
  const items = memoryItems();
  const store = new PendingInvitationStore(items, () => 5);
  for (const raw of ["{", JSON.stringify({ v: 1, kind: "staff", token: TOKEN, receivedAt: 1 }), JSON.stringify({ v: 1, kind: "student", token: "x", receivedAt: 1 }), JSON.stringify({ v: 1, kind: "student", token: TOKEN, receivedAt: 99 })]) {
    items.map.set(PENDING_INVITATION_KEY, raw);
    assert.equal(await store.read(), null, raw);
    assert.equal(items.map.has(PENDING_INVITATION_KEY), false);
  }
});

function fakeSource(initial: string | null) {
  let handler: ((event: { url: string }) => void) | null = null;
  const source: LinkSource = {
    getInitialURL: async () => initial,
    addEventListener: (_type, h) => {
      handler = h;
      return { remove: () => (handler = null) };
    },
  };
  return { source, send: (url: string) => handler?.({ url }), subscribed: () => handler !== null };
}

test("cold-launch invitation becomes pending and announced once ready", async () => {
  const items = memoryItems();
  const intake = new LinkIntake(new PendingInvitationStore(items, () => 7), options);
  const { source } = fakeSource(`edra-student://invite/student/${TOKEN}`);
  await intake.start(source);
  await intake.start(source);
  assert.equal(intake.ready, true);
  assert.deepEqual(intake.pending, { kind: "student", token: TOKEN, receivedAt: 7 });
  assert.equal(intake.lastEvent?.type, "invitation");
  assert.equal(intake.lastEvent?.sequence, 1);
});

test("a stored invitation survives restart without a new event", async () => {
  const items = memoryItems();
  await new PendingInvitationStore(items, () => 7).save({ kind: "booking", token: TOKEN });
  const intake = new LinkIntake(new PendingInvitationStore(items, () => 8), options);
  await intake.start(fakeSource(null).source);
  assert.equal(intake.pending?.kind, "booking");
  assert.equal(intake.lastEvent, null);
});

test("running links replace the pending invitation in arrival order; invalid ones keep it", async () => {
  const intake = new LinkIntake(new PendingInvitationStore(memoryItems(), () => 1), options);
  const { source, send, subscribed } = fakeSource(null);
  await intake.start(source);
  assert.ok(subscribed());
  send(`edra-student://invite/student/${TOKEN}`);
  send(`edra-student://invite/booking/${OTHER}/join`);
  await intake.receive("edra-student://invite/student/bad");
  assert.equal(intake.pending?.token, OTHER);
  assert.equal(intake.lastEvent?.type, "invalidInvitation");
  assert.equal(intake.lastEvent?.sequence, 3);
  await intake.receive("https://example.com/anything");
  assert.equal(intake.lastEvent?.sequence, 3);
  await intake.clearPending();
  assert.equal(intake.pending, null);
  intake.stop();
  assert.ok(!subscribed());
});

test("a storage failure is reported and leaves no pending invitation", async () => {
  const items = memoryItems();
  items.setItemAsync = async () => Promise.reject(new Error("keychain locked"));
  const intake = new LinkIntake(new PendingInvitationStore(items), options);
  await intake.receive(`edra-student://invite/student/${TOKEN}`);
  assert.equal(intake.pending, null);
  assert.equal(intake.lastEvent?.type, "storageFailed");
});
