import assert from "node:assert/strict";
import { test } from "node:test";

import {
  accountFailureOf,
  decodeContactActionValue,
  decodeContactsSnapshot,
  decodePasswordActionValue,
  decodeStudentAccount,
  displayPhone,
  endsContactOperation,
  endsPasswordChallenge,
  failureMessage,
} from "./account.ts";
import { ApiError } from "./client.ts";

const USER_ID = "00000000-0000-4000-8000-000000000001";
const OP_ID = "00000000-0000-4000-8000-000000000002";

const VALID_PREFS = {
  time_format: "12h",
  auto_advance: true,
  playback_speed: 1.25,
  push_classes: true,
  push_assignments: false,
  push_exams: true,
  push_announcements: true,
  class_reminder_minutes: 30,
  save_recent_searches: false,
};

test("decodeStudentAccount parses valid snake_case payload", () => {
  const account = decodeStudentAccount({
    user_id: USER_ID,
    full_name: "Maya Hassan",
    display_name: "Maya",
    name: "Maya",
    avatar_url: "https://cdn.example/a.webp",
    avatar_expires_at: "2027-01-01T00:00:00.000Z",
    avatar_version: "a".repeat(32),
    login_phone: "+201001234567",
    parent_phone: "+201007654321",
    parent_verified: true,
    level_id: "secondary-2",
    level_label: "Second Secondary",
    preferences: VALID_PREFS,
  });
  assert.equal(account.userId, USER_ID);
  assert.equal(account.name, "Maya");
  assert.equal(account.preferences.playbackSpeed, 1.25);
  assert.equal(account.preferences.saveRecentSearches, false);
});

test("decodeStudentAccount rejects unsafe avatar URL or invalid playback speed", () => {
  assert.throws(() =>
    decodeStudentAccount({
      user_id: USER_ID,
      full_name: "Maya",
      display_name: null,
      name: "Maya",
      avatar_url: "http://insecure.example/a.webp",
      avatar_expires_at: null,
      avatar_version: null,
      login_phone: null,
      parent_phone: null,
      parent_verified: false,
      level_id: null,
      level_label: null,
      preferences: VALID_PREFS,
    }),
  );
  assert.throws(() =>
    decodeStudentAccount({
      user_id: USER_ID,
      full_name: "Maya",
      display_name: null,
      name: "Maya",
      avatar_url: null,
      avatar_expires_at: null,
      avatar_version: null,
      login_phone: null,
      parent_phone: null,
      parent_verified: false,
      level_id: null,
      level_label: null,
      preferences: { ...VALID_PREFS, playback_speed: 3 },
    }),
  );
});

test("decodes contact and password action payloads", () => {
  const snap = decodeContactsSnapshot({
    login_phone: "+201001234567",
    parent_phone: null,
    operations: [
      {
        id: OP_ID,
        purpose: "login_phone",
        stage: "old",
        new_phone: "+201009999999",
        recipient_last4: "4567",
        code_sent: true,
        expires_at: null,
        retry_at: null,
      },
    ],
  });
  assert.equal(snap.operations.length, 1);
  assert.equal(decodeContactActionValue({ completed: true }).kind, "completed");
  assert.equal(decodePasswordActionValue({ verified: true }).kind, "verified");
  const ch = decodePasswordActionValue({
    challenge: { id: OP_ID, phone_last4: "4567", expires_at: "2027-01-01T00:05:00Z", retry_at: "2027-01-01T00:01:00Z" },
  });
  assert.equal(ch.kind, "challenge");
});

test("accountFailureOf maps status, reason, field errors and avatar conflict", () => {
  const err = new ApiError("rejected", {
    failure: {
      status: 409,
      code: "ACCOUNT_CONFLICT",
      message: "Changed elsewhere",
      requestId: "r1",
      retryAfter: null,
      details: {
        reason: "avatar_conflict",
        current: { avatar_url: "https://cdn.example/b.webp", avatar_expires_at: null, avatar_version: "b".repeat(32) },
      },
    },
  });
  const mapped = accountFailureOf(err);
  assert.equal(mapped.error.kind, "conflict");
  assert.equal(mapped.error.currentAvatar?.avatarVersion, "b".repeat(32));

  const codeErr = accountFailureOf(
    new ApiError("rejected", {
      failure: { status: 400, code: "INVALID_CODE", message: "bad", requestId: null, retryAfter: null, details: { reason: "invalid_code" } },
    }),
  );
  assert.equal(failureMessage(codeErr.error), "That code is incorrect.");
  assert.equal(displayPhone("+201001234567"), "01001234567");
  assert.equal(endsContactOperation("locked"), true);
  assert.equal(endsContactOperation("invalid_code"), false);
  assert.equal(endsPasswordChallenge("expired"), true);
  assert.equal(endsPasswordChallenge("invalid_code"), false);
});
