import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  PushPermissionTracker,
  createPushPermissionAdapter,
  mapPermissionStatus,
  type NativeNotificationModule,
  type PushPermissionAdapter,
  type PushPermissionStatus,
} from "./pushPermissionCore.ts";

const ANDROID_RESULTS = {
  GRANTED: "granted",
  DENIED: "denied",
  NEVER_ASK_AGAIN: "never_ask_again",
} as const;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("pushPermissionCore", () => {
  test("mapPermissionStatus accepts known states and maps unknown to unavailable", () => {
    assert.equal(mapPermissionStatus("granted"), "granted");
    assert.equal(mapPermissionStatus("denied"), "denied");
    assert.equal(mapPermissionStatus("restricted"), "restricted");
    assert.equal(mapPermissionStatus("undetermined"), "undetermined");
    assert.equal(mapPermissionStatus("ephemeral"), "unavailable");
    assert.equal(mapPermissionStatus(undefined), "unavailable");
  });

  test("iOS delegates status and explicit request to EdraNotificationPermission", async () => {
    let current = "undetermined";
    let requests = 0;
    let settingsOpened = 0;
    const mod: NativeNotificationModule = {
      async getStatusAsync() {
        return current;
      },
      async requestAsync() {
        requests += 1;
        if (current === "undetermined") current = "granted";
        return current;
      },
    };
    const adapter = createPushPermissionAdapter({
      os: "ios",
      version: "18.0",
      ios: { module: mod },
      openSettings: async () => {
        settingsOpened += 1;
      },
    });

    assert.equal(await adapter.check(), "undetermined");
    assert.equal(requests, 0, "check never prompts");

    assert.equal(await adapter.request(), "granted");
    assert.equal(requests, 1);
    assert.equal(settingsOpened, 0);

    // Denied and restricted are surfaced without opening Settings automatically.
    current = "denied";
    assert.equal(await adapter.check(), "denied");
    assert.equal(await adapter.request(), "denied");
    assert.equal(settingsOpened, 0);

    current = "restricted";
    assert.equal(await adapter.check(), "restricted");
    assert.equal(await adapter.request(), "restricted");
    assert.equal(settingsOpened, 0);

    // Foreground return after enabling in iOS Settings.
    current = "granted";
    assert.equal(await adapter.check(), "granted");
  });

  test("iOS falls back to unavailable and openSettings when native module is absent", async () => {
    let settingsOpened = 0;
    const adapter = createPushPermissionAdapter({
      os: "ios",
      version: "18.0",
      ios: { module: null, expo: null },
      openSettings: async () => {
        settingsOpened += 1;
      },
    });

    assert.equal(await adapter.check(), "unavailable");
    assert.equal(await adapter.request(), "unavailable");
    assert.equal(settingsOpened, 1);
  });

  test("iOS returns unavailable if native module rejects", async () => {
    const adapter = createPushPermissionAdapter({
      os: "ios",
      version: "18.0",
      ios: {
        module: {
          getStatusAsync: async () => {
            throw new Error("boom");
          },
          requestAsync: async () => {
            throw new Error("boom");
          },
        },
      },
      openSettings: async () => {},
    });

    assert.equal(await adapter.check(), "unavailable");
    assert.equal(await adapter.request(), "unavailable");
  });

  test("Android 13+ respects OS blocks, NEVER_ASK_AGAIN, and foreground re-check", async () => {
    let granted = false;
    let nextRequest: string = ANDROID_RESULTS.NEVER_ASK_AGAIN;
    let requestCalls = 0;
    const adapter = createPushPermissionAdapter({
      os: "android",
      version: 34,
      android: {
        check: async () => granted,
        request: async () => {
          requestCalls += 1;
          return nextRequest;
        },
        results: ANDROID_RESULTS,
      },
      openSettings: async () => {},
    });

    assert.equal(await adapter.check(), "denied");
    assert.equal(await adapter.request(), "denied");
    assert.equal(requestCalls, 1);

    // After NEVER_ASK_AGAIN, subsequent request checks instead of re-prompting.
    assert.equal(await adapter.request(), "denied");
    assert.equal(requestCalls, 1);

    // User enables notifications in Android Settings and returns.
    granted = true;
    assert.equal(await adapter.check(), "granted");

    // User revokes in Android Settings and returns.
    granted = false;
    assert.equal(await adapter.check(), "denied");
    nextRequest = ANDROID_RESULTS.GRANTED;
    assert.equal(await adapter.request(), "granted");
    assert.equal(requestCalls, 2);
  });

  test("Android < 33 reads native NotificationManager status without invoking PermissionsAndroid", async () => {
    let permissionsCalled = false;
    let status = "granted";
    let settingsOpened = 0;
    const mod: NativeNotificationModule = {
      getStatusAsync: async () => status,
      requestAsync: async () => status,
    };
    const adapter = createPushPermissionAdapter({
      os: "android",
      version: 32,
      android: {
        check: async () => {
          permissionsCalled = true;
          return false;
        },
        request: async () => {
          permissionsCalled = true;
          return ANDROID_RESULTS.DENIED;
        },
        results: ANDROID_RESULTS,
        module: mod,
      },
      openSettings: async () => {
        settingsOpened += 1;
      },
    });

    assert.equal(await adapter.check(), "granted");
    assert.equal(await adapter.request(), "granted");

    // Blocked in Android Settings: surfaces denied without auto-opening Settings or invoking PermissionsAndroid.
    status = "denied";
    assert.equal(await adapter.check(), "denied");
    assert.equal(await adapter.request(), "denied");
    assert.equal(settingsOpened, 0);

    // Foreground return after re-enabling in Android Settings.
    const seen: PushPermissionStatus[] = [];
    const updated = deferred<void>();
    const tracker = new PushPermissionTracker(adapter, (s) => {
      seen.push(s);
      updated.resolve();
    });
    status = "granted";
    tracker.handleAppState("active");
    await updated.promise;
    assert.deepEqual(seen, ["granted"]);
    tracker.dispose();

    assert.equal(permissionsCalled, false);
  });

  test("Android < 33 reports unavailable (not granted) when native module is missing or rejects", async () => {
    let settingsOpened = 0;
    const missing = createPushPermissionAdapter({
      os: "android",
      version: 24,
      android: {
        check: async () => true,
        request: async () => ANDROID_RESULTS.GRANTED,
        results: ANDROID_RESULTS,
        module: null,
      },
      openSettings: async () => {
        settingsOpened += 1;
      },
    });

    assert.equal(await missing.check(), "unavailable");
    assert.equal(await missing.request(), "unavailable");
    assert.equal(settingsOpened, 1);

    const rejecting = createPushPermissionAdapter({
      os: "android",
      version: 31,
      android: {
        check: async () => true,
        request: async () => ANDROID_RESULTS.GRANTED,
        results: ANDROID_RESULTS,
        module: {
          getStatusAsync: async () => {
            throw new Error("boom");
          },
          requestAsync: async () => {
            throw new Error("boom");
          },
        },
      },
      openSettings: async () => {},
    });

    assert.equal(await rejecting.check(), "unavailable");
    assert.equal(await rejecting.request(), "unavailable");

    const omittedAndroid = createPushPermissionAdapter({
      os: "android",
      version: 30,
      openSettings: async () => {
        settingsOpened += 1;
      },
    });
    assert.equal(await omittedAndroid.check(), "unavailable");
    assert.equal(await omittedAndroid.request(), "unavailable");
    assert.equal(settingsOpened, 2);
  });

  test("Android 33 uses PermissionsAndroid rather than the pre-33 native module", async () => {
    let nativeCalled = false;
    let checkCalls = 0;
    const adapter = createPushPermissionAdapter({
      os: "android",
      version: 33,
      android: {
        check: async () => {
          checkCalls += 1;
          return true;
        },
        request: async () => ANDROID_RESULTS.GRANTED,
        results: ANDROID_RESULTS,
        module: {
          getStatusAsync: async () => {
            nativeCalled = true;
            return "denied";
          },
          requestAsync: async () => {
            nativeCalled = true;
            return "denied";
          },
        },
      },
      openSettings: async () => {},
    });

    assert.equal(await adapter.check(), "granted");
    assert.equal(checkCalls, 1);
    assert.equal(nativeCalled, false);
  });

  test("PushPermissionTracker refreshes on active, drops stale results, and stops after dispose", async () => {
    const first = deferred<PushPermissionStatus>();
    const second = deferred<PushPermissionStatus>();
    const queue = [first.promise, second.promise];
    const adapter: PushPermissionAdapter = {
      check: () => queue.shift() ?? Promise.resolve("restricted"),
      request: async () => "granted",
      openSettings: async () => {},
    };

    const seen: PushPermissionStatus[] = [];
    const tracker = new PushPermissionTracker(adapter, (s) => seen.push(s));

    const p1 = tracker.refresh();
    tracker.handleAppState("background");
    tracker.handleAppState("inactive");
    assert.equal(queue.length, 1, "only active triggers refresh");

    tracker.handleAppState("active");
    assert.equal(queue.length, 0);

    second.resolve("granted");
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(seen, ["granted"]);

    // Late resolution of earlier check is ignored.
    first.resolve("denied");
    await p1;
    assert.deepEqual(seen, ["granted"]);

    // After dispose, updates are ignored.
    tracker.dispose();
    await tracker.refresh();
    assert.deepEqual(seen, ["granted"]);
  });
});
