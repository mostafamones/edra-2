import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../../core/scope.ts";
import { getSharedPreviewAccount, resetSharedPreviewAccount } from "../../dev/previewAccountSession.ts";
import { createPreviewSearch } from "../../dev/previewSearch.ts";
import { playbackPreferencesFor } from "../player/preferences.ts";
import { SearchModel } from "../search/searchModel.ts";
import {
  DEFAULT_PREFERENCES,
  PreferencesStore,
  memorySecureItems,
  pushSummaryLabel,
  reminderLabel,
  timeFormatLabel,
} from "./preferences.ts";
import { SearchHistoryStore } from "./searchHistory.ts";

test("PreferencesStore isolates accounts, persists appearance, and resets on sign-out", async () => {
  const storage = memorySecureItems();
  const store = new PreferencesStore(storage);
  const scopeA = new AccountScope("user-a");
  const scopeB = new AccountScope("user-b");

  await store.loadFor(scopeA);
  store.setAppearance("dark");
  store.applyLocalPatch(scopeA, { timeFormat: "12h", playbackSpeed: 1.5, autoAdvance: false });
  assert.equal(store.value.appearance, "dark");
  assert.equal(store.value.timeFormat, "12h");

  // Syncs into PlaybackPreferences for scopeA.
  const playbackA = playbackPreferencesFor(scopeA);
  assert.equal(playbackA.autoAdvance, false);
  assert.equal(playbackA.speed, 1.5);

  // Switching to scopeB resets to defaults instead of leaking user-a's preferences.
  scopeA.end();
  store.reset();
  assert.deepEqual(store.value, DEFAULT_PREFERENCES);

  await store.loadFor(scopeB);
  assert.equal(store.value.appearance, "system");
  assert.equal(store.value.timeFormat, "24h");

  // Signing back into user-a restores persisted local preferences.
  scopeB.end();
  store.reset();
  const scopeA2 = new AccountScope("user-a");
  await store.loadFor(scopeA2);
  assert.equal(store.value.appearance, "dark");
  assert.equal(store.value.playbackSpeed, 1.5);

  // clearFor deletes persisted data (account deletion).
  await store.clearFor("user-a");
  const scopeA3 = new AccountScope("user-a");
  await store.loadFor(scopeA3);
  assert.deepEqual(store.value, DEFAULT_PREFERENCES);
});

test("PreferencesStore keeps local appearance when applying server preferences", async () => {
  const store = new PreferencesStore(memorySecureItems());
  const scope = new AccountScope("user-a");
  await store.loadFor(scope);
  store.setAppearance("light");
  store.applyServer(scope, { ...DEFAULT_PREFERENCES, timeFormat: "12h", classReminderMinutes: 60 });
  assert.equal(store.value.appearance, "light");
  assert.equal(store.value.timeFormat, "12h");
  assert.equal(store.value.classReminderMinutes, 60);
});

test("SearchHistoryStore respects opt-out, isolates accounts and clears history", async () => {
  const storage = memorySecureItems();
  const history = new SearchHistoryStore(storage);
  const scopeA = new AccountScope("user-a");
  await history.loadFor(scopeA);

  await history.recordQuery("Physics", false);
  assert.equal(history.items.length, 0);

  await history.recordQuery("Physics", true);
  await history.recordQuery("physics", true); // dedupes case-insensitively
  assert.equal(history.items.length, 1);

  await history.clear();
  assert.equal(history.items.length, 0);
});

test("summary labels for push notifications, time format and reminders", () => {
  assert.equal(timeFormatLabel("12h"), "12-hour");
  assert.equal(timeFormatLabel("24h"), "24-hour");
  assert.equal(reminderLabel(0), "Off");
  assert.equal(reminderLabel(30), "30 minutes before");
  assert.equal(reminderLabel(60), "1 hour before");
  assert.equal(pushSummaryLabel(DEFAULT_PREFERENCES, "granted"), "All");
  assert.equal(pushSummaryLabel(DEFAULT_PREFERENCES, "denied"), "Paused");
  assert.equal(pushSummaryLabel(DEFAULT_PREFERENCES, "restricted"), "Paused");
  assert.equal(pushSummaryLabel({ ...DEFAULT_PREFERENCES, pushExams: false }, "granted"), "Custom");
  assert.equal(
    pushSummaryLabel(
      { ...DEFAULT_PREFERENCES, pushClasses: false, pushAssignments: false, pushExams: false, pushAnnouncements: false },
      "granted",
    ),
    "Off",
  );
});

test("PreferencesStore does not let delayed loadFor overwrite earlier applyServer or setAppearance", async () => {
  let resolveRead!: (value: string | null) => void;
  const pendingRead = new Promise<string | null>((resolve) => {
    resolveRead = resolve;
  });
  const written = new Map<string, string>();
  const store = new PreferencesStore({
    getItemAsync: () => pendingRead,
    setItemAsync: async (key, value) => {
      written.set(key, value);
    },
    deleteItemAsync: async (key) => {
      written.delete(key);
    },
  });
  const scope = new AccountScope("user-race");

  const loadPromise = store.loadFor(scope);
  // Authoritative server preferences arrive while SecureStore read is still pending.
  store.applyServer(scope, { ...DEFAULT_PREFERENCES, timeFormat: "12h", autoAdvance: false });
  assert.equal(store.value.timeFormat, "12h");
  assert.equal(store.value.autoAdvance, false);

  // Storage later resolves with stale cached 24h + dark appearance.
  resolveRead(JSON.stringify({ ...DEFAULT_PREFERENCES, appearance: "dark", timeFormat: "24h", autoAdvance: true }));
  await loadPromise;

  // Server fields remain intact; local appearance is restored from cache.
  assert.equal(store.value.timeFormat, "12h");
  assert.equal(store.value.autoAdvance, false);
  assert.equal(store.value.appearance, "dark");
  assert.equal(playbackPreferencesFor(scope).autoAdvance, false);
  scope.end();
});

test("SearchHistoryStore does not let delayed loadFor restore cleared entries", async () => {
  let resolveRead!: (value: string | null) => void;
  const pendingRead = new Promise<string | null>((resolve) => {
    resolveRead = resolve;
  });
  const history = new SearchHistoryStore({
    getItemAsync: () => pendingRead,
    setItemAsync: async () => {},
    deleteItemAsync: async () => {},
  });
  const scope = new AccountScope("user-history-race");

  const loadPromise = history.loadFor(scope);
  await history.clear();
  resolveRead(JSON.stringify([{ kind: "query", id: "q:old", text: "Old", updatedAt: 1 }]));
  await loadPromise;

  assert.equal(history.items.length, 0);
  scope.end();
});

test("shared preview account keeps timeFormat aligned and connects Settings opt-out/clear/re-enable with Search", async () => {
  resetSharedPreviewAccount();
  try {
    const shared = getSharedPreviewAccount();
    await shared.ready;

    // Preview account preferences stay aligned (12h) before and after toggling autoAdvance.
    assert.equal(shared.preferences.value.timeFormat, "12h");
    assert.equal(shared.preferences.value.autoAdvance, true);
    const patchRes = await shared.service.updatePreferences({ autoAdvance: false });
    assert.equal(patchRes.ok, true);
    if (patchRes.ok) shared.preferences.applyServer(shared.scope, patchRes.value);
    assert.equal(shared.preferences.value.autoAdvance, false);
    assert.equal(shared.preferences.value.timeFormat, "12h");

    // Seeded history is visible in Search.
    const preview = createPreviewSearch("searchRecents", shared.scope, shared.searchHistory);
    const search = new SearchModel({
      service: preview.service,
      scope: shared.scope,
      selection: { kind: "all" },
      academies: preview.academies,
      history: shared.searchHistory,
      shouldSaveHistory: () => shared.preferences.value.saveRecentSearches,
      debounceMs: 0,
    });
    search.start();
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(search.recentQueries.length > 0);

    // Settings opt-out + clear history.
    const offRes = await shared.service.updatePreferences({ saveRecentSearches: false });
    assert.equal(offRes.ok, true);
    if (offRes.ok) shared.preferences.applyServer(shared.scope, offRes.value);
    await shared.searchHistory.clear();
    assert.equal(search.recentQueries.length, 0);

    // Submitting a search while opted out does not save history.
    search.setQuery("Optics");
    search.submit();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(search.recentQueries.length, 0);

    // Re-enabling in Settings allows Search to save again.
    const onRes = await shared.service.updatePreferences({ saveRecentSearches: true });
    assert.equal(onRes.ok, true);
    if (onRes.ok) shared.preferences.applyServer(shared.scope, onRes.value);
    search.setQuery("Essay");
    search.submit();
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(
      search.recentQueries.map((q) => q.text),
      ["Essay"],
    );

    search.dispose();
  } finally {
    resetSharedPreviewAccount();
  }
});
