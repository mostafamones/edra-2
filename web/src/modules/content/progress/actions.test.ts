import { beforeEach, expect, it, vi } from "vitest";
import { throughTransport } from "@/modules/transport.test-support";
vi.mock("@tanstack/react-start/server-only", () => ({}));
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), video: vi.fn(), update: vi.fn(), eq: vi.fn(), is: vi.fn() }));
vi.mock("../access/data", () => ({ learningCaller: async () => ({ db: { rpc: mocks.rpc } }) }));
vi.mock("../media", () => ({ mediaAdmin: () => ({ from: () => ({ update: mocks.update }) }) }));
vi.mock("@/lib/video/bunny", async (original) => ({ ...(await original<typeof import("@/lib/video/bunny")>()), readVideo: mocks.video }));
import { saveVideoProgress, startVideoProgress } from "./actions.server";
const academyId = "10000000-0000-4000-8000-000000000001", lessonId = "10000000-0000-4000-8000-000000000002";
const itemId = "10000000-0000-4000-8000-000000000003", sessionId = "10000000-0000-4000-8000-000000000004";
beforeEach(() => {
  vi.clearAllMocks(); mocks.update.mockReturnValue({ eq: mocks.eq }); mocks.eq.mockReturnValue({ eq: mocks.eq, is: mocks.is }); mocks.is.mockResolvedValue({ error: null });
});
it("never contacts the video provider or privileged storage when playback authority is denied", async () => {
  mocks.rpc.mockResolvedValue({ error: { message: "access_required" }, data: null });
  expect(await startVideoProgress({ academyId, lessonId, itemId })).toEqual({ ok: false, message: "Active lesson access is required." });
  expect(mocks.video).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled();
});
it("uses the persisted trusted duration and strips provider identifiers", async () => {
  mocks.rpc.mockResolvedValue({ error: null, data: { sessionId, assetId: itemId, providerAssetId: "bunny-id", durationSeconds: 100, positionSeconds: 40 } });
  expect(await startVideoProgress({ academyId, lessonId, itemId })).toEqual({ ok: true, value: { sessionId, durationSeconds: 100, positionSeconds: 40 } });
  expect(mocks.video).not.toHaveBeenCalled();
});
it("backfills an older authorized video with the provider's duration", async () => {
  mocks.rpc.mockResolvedValue({ error: null, data: { sessionId, assetId: itemId, providerAssetId: "bunny-id", durationSeconds: null, positionSeconds: 0 } });
  mocks.video.mockResolvedValue({ guid: "bunny-id", status: 4, length: 125 });
  expect(await startVideoProgress({ academyId, lessonId, itemId })).toMatchObject({ ok: true, value: { durationSeconds: 125 } });
  expect(mocks.update).toHaveBeenCalledWith({ duration_seconds: 125 });
  expect(mocks.eq).toHaveBeenCalledWith("provider_asset_id", "bunny-id");
});
it("rejects a forged non-finite checkpoint before contacting the database", async () => {
  expect(await saveVideoProgress({ academyId, lessonId, sessionId, sequence: 1, position: Infinity, ranges: [] })).toMatchObject({ ok: false });
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("reports a lost access grant instead of claiming progress was saved", async () => {
  mocks.rpc.mockResolvedValue({ error: { message: "access_required" }, data: null });
  expect(await saveVideoProgress({ academyId, lessonId, sessionId, sequence: 2, position: 20, ranges: [[10, 20]] })).toEqual({ ok: false, message: "Active lesson access is required." });
});

it("transports authorized start and checkpoint results", async () => {
  mocks.rpc.mockResolvedValueOnce({ error: null, data: { sessionId, assetId: itemId, providerAssetId: "bunny-id", durationSeconds: 100, positionSeconds: 40 } });
  const started = await startVideoProgress({ academyId, lessonId, itemId });
  expect(await throughTransport(started)).toEqual(started);
  mocks.rpc.mockResolvedValueOnce({ error: null, data: { positionSeconds: 20, watchedSeconds: 10, durationSeconds: 100, completed: false } });
  const saved = await saveVideoProgress({ academyId, lessonId, sessionId, sequence: 1, position: 20, ranges: [[10, 20]] });
  expect(saved.ok).toBe(true);
  expect(await throughTransport(saved)).toEqual(saved);
});
it("keeps open-only YouTube plays separate from provider duration backfill", async () => {
  mocks.rpc.mockResolvedValue({ error: null, data: { sessionId, assetId: itemId, providerAssetId: null, youtubeId: "4BUq8tldjyo", durationSeconds: null, positionSeconds: 0 } });
  expect(await startVideoProgress({ academyId, lessonId, itemId })).toEqual({ ok: true, value: { sessionId, durationSeconds: null, positionSeconds: 0 } });
  expect(mocks.video).not.toHaveBeenCalled();
});
