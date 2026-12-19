import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeQuestionImages, needsImageRefresh } from "./work.ts";

const imageId = "00000000-0000-4000-8000-000000000001";
const missingId = "00000000-0000-4000-8000-000000000002";
const issued = (at: number, seconds = 60) => ({ issuedAt: new Date(at).toISOString(), expiresAt: new Date(at + seconds * 1000).toISOString() });

test("question signatures time the server lifetime on the device clock, omit missing images and ignore unrequested URLs", () => {
  const url = "https://example.test/image";
  const sentAt = Date.parse("2026-12-16T10:00:00.000Z");
  const response = decodeQuestionImages({ ...issued(sentAt), urls: { [imageId]: url, other: url } }, [imageId, missingId], sentAt);
  assert.deepEqual(response, { expiresAt: new Date(sentAt + 60_000).toISOString(), urls: { [imageId]: url } });
  assert.equal(needsImageRefresh(response.expiresAt, sentAt + 54_999), false);
  assert.equal(needsImageRefresh(response.expiresAt, sentAt + 55_000), true);
  assert.equal(needsImageRefresh(response.expiresAt, sentAt + 60_001), true);
});

test("a skewed device clock neither rejects fresh signatures nor keeps them past their lifetime", () => {
  const sentAt = Date.now();
  // Server clock one hour behind and one hour ahead of the device.
  for (const skew of [-3_600_000, 3_600_000]) {
    const response = decodeQuestionImages({ ...issued(sentAt + skew), urls: {} }, [imageId], sentAt);
    assert.equal(Date.parse(response.expiresAt), sentAt + 60_000);
    assert.equal(needsImageRefresh(response.expiresAt, sentAt + 1_000), false);
    assert.equal(needsImageRefresh(response.expiresAt, sentAt + 60_000), true);
  }
});

test("question signatures reject missing or impossible lifetimes and insecure URLs", () => {
  const now = Date.now();
  assert.throws(() => decodeQuestionImages({ expiresAt: new Date(now + 60_000).toISOString(), urls: {} }, [imageId]));
  assert.throws(() => decodeQuestionImages({ ...issued(now, 0), urls: {} }, [imageId]));
  assert.throws(() => decodeQuestionImages({ ...issued(now, -60), urls: {} }, [imageId]));
  assert.throws(() => decodeQuestionImages({ ...issued(now), urls: { [imageId]: "http://example.test/image" } }, [imageId]));
});
