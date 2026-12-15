import assert from "node:assert/strict";
import { test } from "node:test";

import { classifySessionError } from "./classify.ts";
import { CHUNK_LENGTH, chunkedSecureStorage, deviceOnlyItems, type SecureStoreModule } from "./secureStorage.ts";

function memoryStore() {
  const map = new Map<string, string>();
  const options: unknown[] = [];
  const store: SecureStoreModule = {
    getItemAsync: async (k, o) => (options.push(o), map.get(k) ?? null),
    setItemAsync: async (k, v, o) => void (options.push(o), map.set(k, v)),
    deleteItemAsync: async (k, o) => void (options.push(o), map.delete(k)),
  };
  return { map, options, store };
}

test("every secure item call uses the device-only accessibility", async () => {
  const { store, options } = memoryStore();
  const items = deviceOnlyItems(store, 42);
  await items.setItemAsync("k", "v");
  await items.getItemAsync("k");
  await items.deleteItemAsync("k");
  assert.deepEqual(options, [{ keychainAccessible: 42 }, { keychainAccessible: 42 }, { keychainAccessible: 42 }]);
});

test("large values round-trip through chunks without splitting surrogate pairs", async () => {
  const { map, store } = memoryStore();
  const storage = chunkedSecureStorage(deviceOnlyItems(store, 0));
  const value = "a".repeat(CHUNK_LENGTH - 1) + "😀" + "b".repeat(CHUNK_LENGTH * 2);
  await storage.setItem("s", value);
  assert.equal(await storage.getItem("s"), value);
  for (const [key, chunk] of map) if (key !== "s") assert.ok(chunk.length <= CHUNK_LENGTH && !/[\uD800-\uDBFF]$/.test(chunk));
});

test("rewrites switch generations and remove old chunks; removal clears everything", async () => {
  const { map, store } = memoryStore();
  const storage = chunkedSecureStorage(deviceOnlyItems(store, 0));
  await storage.setItem("s", "x".repeat(CHUNK_LENGTH * 3));
  await storage.setItem("s", "short");
  assert.equal(await storage.getItem("s"), "short");
  assert.deepEqual([...map.keys()].sort(), ["s", "s.2.0"]);
  await storage.removeItem("s");
  assert.equal(map.size, 0);
  assert.equal(await storage.getItem("s"), null);
});

test("a corrupt manifest or missing chunk reads as no session", async () => {
  const { map, store } = memoryStore();
  const storage = chunkedSecureStorage(deviceOnlyItems(store, 0));
  map.set("s", "{not json");
  assert.equal(await storage.getItem("s"), null);
  map.set("s", JSON.stringify({ generation: 1, count: 2 }));
  map.set("s.1.0", "a");
  assert.equal(await storage.getItem("s"), null);
});

test("session errors are classified by type and server code, never message", () => {
  const auth = (name: string, extra: object = {}) => ({ __isAuthError: true, name, ...extra });
  assert.equal(classifySessionError(auth("AuthSessionMissingError")), "signedOut");
  assert.equal(classifySessionError(auth("AuthApiError", { status: 400, code: "refresh_token_not_found" })), "signedOut");
  assert.equal(classifySessionError(auth("AuthApiError", { status: 400, code: "other" })), "unavailable");
  assert.equal(classifySessionError(auth("AuthApiError", { status: 503, code: "session_expired" })), "unavailable");
  assert.equal(classifySessionError(auth("AuthApiError", { status: 429 })), "unavailable");
  assert.equal(classifySessionError(auth("AuthRetryableFetchError")), "unavailable");
  assert.equal(classifySessionError(auth("AuthRefreshDiscardedError")), "cancelled");
  assert.equal(classifySessionError({ name: "AbortError" }), "cancelled");
  assert.equal(classifySessionError(new Error("session_not_found")), "unavailable");
});
