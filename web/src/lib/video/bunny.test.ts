import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start/server-only", () => ({}));
import {
  createVideo, deleteVideo, playbackUrls, readVideo, uploadTicket, validVideoWebhook, videoProcessing,
  TUS_ENDPOINT, VIDEO_NOT_CONFIGURED, VIDEO_UNAVAILABLE,
} from "./bunny";

const GUID = "5d0b1c3e-8f2a-4b6c-9d7e-1a2b3c4d5e6f";
const NOW = 1800000000000;

beforeEach(() => {
  vi.stubEnv("BUNNY_STREAM_LIBRARY_ID", "42");
  vi.stubEnv("BUNNY_STREAM_API_KEY", "library-key");
  vi.stubEnv("BUNNY_STREAM_CDN_HOSTNAME", "vz-test.b-cdn.net");
  vi.stubEnv("BUNNY_STREAM_TOKEN_KEY", "test-token-key");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function provider(responses: Response[]) {
  const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => { const next = responses.shift(); if (!next) throw new Error("Unexpected provider call"); return next; });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

describe("Bunny Stream API requests", () => {
  it("creates a library video titled with the Edra asset id using the library key", async () => {
    const fetcher = provider([Response.json({ guid: GUID, status: 0 })]);
    expect(await createVideo("asset-id")).toBe(GUID);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://video.bunnycdn.com/library/42/videos");
    expect(init).toMatchObject({ method: "POST", body: JSON.stringify({ title: "asset-id" }), headers: { AccessKey: "library-key" } });
  });

  it("refuses a malformed provider answer instead of binding it", async () => {
    provider([Response.json({ guid: "../other" })]);
    await expect(createVideo("asset-id")).rejects.toThrow(VIDEO_UNAVAILABLE);
  });

  it("normalizes setup, outage and network failures without provider detail", async () => {
    vi.stubEnv("BUNNY_STREAM_API_KEY", "");
    await expect(createVideo("asset-id")).rejects.toThrow(VIDEO_NOT_CONFIGURED);
    vi.stubEnv("BUNNY_STREAM_API_KEY", "library-key");
    provider([new Response('{"Message":"Invalid AccessKey abc"}', { status: 401 }), new Response('{"Message":"internal detail"}', { status: 500 })]);
    await expect(readVideo(GUID)).rejects.toThrow(VIDEO_NOT_CONFIGURED);
    await expect(readVideo(GUID)).rejects.toThrow(VIDEO_UNAVAILABLE);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("connect ECONNREFUSED"); }));
    await expect(readVideo(GUID)).rejects.toMatchObject({ status: 503, message: VIDEO_UNAVAILABLE });
  });

  it("reads a video and treats a missing one as gone", async () => {
    const fetcher = provider([Response.json({ guid: GUID, status: 4, length: 125 }), new Response(null, { status: 404 })]);
    expect(await readVideo(GUID)).toMatchObject({ status: 4, length: 125 });
    expect(fetcher.mock.calls[0][0]).toBe(`https://video.bunnycdn.com/library/42/videos/${GUID}`);
    expect(await readVideo(GUID)).toBeNull();
  });

  it("never sends an unvalidated id into a provider path", async () => {
    const fetcher = provider([]);
    await expect(readVideo("../../videos")).rejects.toThrow(VIDEO_UNAVAILABLE);
    await expect(deleteVideo("x/y")).rejects.toThrow(VIDEO_UNAVAILABLE);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("idempotent deletion", () => {
  it("deletes the video and accepts an empty answer", async () => {
    const fetcher = provider([new Response(null, { status: 200 })]);
    await deleteVideo(GUID);
    expect(fetcher.mock.calls[0]).toMatchObject([`https://video.bunnycdn.com/library/42/videos/${GUID}`, { method: "DELETE" }]);
  });
  it("can retry after provider deletion already succeeded, and skips assets that never reached the provider", async () => {
    const fetcher = provider([new Response(null, { status: 404 })]);
    await expect(deleteVideo(GUID)).resolves.toBeUndefined();
    await expect(deleteVideo(null)).resolves.toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("fails rather than claiming deletion when the provider is unavailable", async () => {
    provider([new Response(null, { status: 503 })]);
    await expect(deleteVideo(GUID)).rejects.toThrow(VIDEO_UNAVAILABLE);
  });
});

it("maps every Bunny video status to an Edra processing state and keeps only a trusted duration", () => {
  const state = (status: number, length?: number) => videoProcessing({ guid: GUID, status, length });
  expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map(status => state(status).status))
    .toEqual(["uploading", "processing", "processing", "processing", "ready", "failed", "failed", "processing", "ready"]);
  expect(state(4, 125).durationSeconds).toBe(125);
  expect(state(4, 0).durationSeconds).toBeNull();
  expect(state(4, 43201).durationSeconds).toBeNull();
  expect(videoProcessing(null)).toEqual({ status: "failed", durationSeconds: null });
});

describe("presigned TUS uploads", () => {
  it("signs SHA256(library + key + expiry + video) for one video for at least an hour", () => {
    const ticket = uploadTicket(GUID, NOW);
    const expires = Number(ticket.headers.AuthorizationExpire);
    expect(expires).toBeGreaterThanOrEqual(NOW / 1000 + 3600);
    expect(ticket).toEqual({
      endpoint: TUS_ENDPOINT, expiresAt: expires,
      headers: { AuthorizationSignature: createHash("sha256").update(`42library-key${expires}${GUID}`).digest("hex"), AuthorizationExpire: String(expires), VideoId: GUID, LibraryId: "42" },
    });
    expect(JSON.stringify(ticket)).not.toContain("library-key");
  });
  it("requires configuration", () => {
    vi.stubEnv("BUNNY_STREAM_LIBRARY_ID", "");
    expect(() => uploadTicket(GUID)).toThrow(VIDEO_NOT_CONFIGURED);
  });
});

describe("signed playback", () => {
  // Generated with Bunny CDN's HS256 directory path token signer.
  const digest = createHmac("sha256", "test-token-key").update(`/${GUID}/`).update("1800000900").update(`token_path=/${GUID}/`).digest("base64url");
  const prefix = `https://vz-test.b-cdn.net/bcdn_token=HS256-${digest}&token_path=%2F${GUID}%2F&expires=1800000900/${GUID}`;
  it("matches Bunny's HS256 directory path token for the playlist and poster", () => {
    expect(playbackUrls(GUID, undefined, NOW)).toEqual({ streamUrl: `${prefix}/playlist.m3u8`, thumbnailUrl: `${prefix}/thumbnail.jpg`, expires: 1800000900 });
  });
  it("caps expiry at the access deadline and refuses an expired one", () => {
    const capped = playbackUrls(GUID, NOW / 1000 + 60, NOW);
    expect(capped.expires).toBe(NOW / 1000 + 60);
    const cappedDigest = createHmac("sha256", "test-token-key").update(`/${GUID}/`).update(String(NOW / 1000 + 60)).update(`token_path=/${GUID}/`).digest("base64url");
    expect(capped.streamUrl).toContain(`/bcdn_token=HS256-${cappedDigest}&`);
    expect(() => playbackUrls(GUID, NOW / 1000, NOW)).toThrow("expired");
    expect(() => playbackUrls(GUID, NaN, NOW)).toThrow("expired");
  });
  it("requires configuration and never puts the signing key in a URL", () => {
    expect(JSON.stringify(playbackUrls(GUID, undefined, NOW))).not.toContain("test-token-key");
    vi.stubEnv("BUNNY_STREAM_TOKEN_KEY", "");
    expect(() => playbackUrls(GUID)).toThrow("Protected video playback is not configured.");
  });
});

describe("webhook authentication", () => {
  const body = `{"VideoLibraryId":42,"VideoGuid":"${GUID}","Status":3}`;
  const signed = (signature: string, extra: Record<string, string> = {}) => new Headers({
    "x-bunnystream-signature-version": "v1", "x-bunnystream-signature-algorithm": "hmac-sha256", "x-bunnystream-signature": signature, ...extra,
  });
  const valid = createHmac("sha256", "read-only-key").update(body).digest("hex");
  it("accepts the v1 HMAC over the exact raw body", () => expect(validVideoWebhook(body, signed(valid), "read-only-key")).toBe(true));
  it("rejects altered bodies, other keys, other versions and malformed signatures", () => {
    expect(validVideoWebhook(body + " ", signed(valid), "read-only-key")).toBe(false);
    expect(validVideoWebhook(body, signed(valid), "other-key")).toBe(false);
    expect(validVideoWebhook(body, signed(valid, { "x-bunnystream-signature-version": "v2" }), "read-only-key")).toBe(false);
    expect(validVideoWebhook(body, signed(valid, { "x-bunnystream-signature-algorithm": "sha1" }), "read-only-key")).toBe(false);
    expect(validVideoWebhook(body, signed("abcd"), "read-only-key")).toBe(false);
    expect(validVideoWebhook(body, new Headers(), "read-only-key")).toBe(false);
    expect(validVideoWebhook(body, signed(valid), "")).toBe(false);
  });
});
