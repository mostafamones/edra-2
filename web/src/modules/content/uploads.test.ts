import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start/server-only", () => ({}));

const ACADEMY = "10000000-0000-4000-8000-000000000001", LESSON = "10000000-0000-4000-8000-000000000002", ASSET = "10000000-0000-4000-8000-000000000003";
const OLD = "5d0b1c3e-8f2a-4b6c-9d7e-1a2b3c4d5e6f", NEW = "6e1c2d4f-9a3b-4c7d-8e8f-2b3c4d5e6f70";
const mocks = vi.hoisted(() => ({
  asset: {} as Record<string, unknown>, later: [] as Record<string, unknown>[], rpc: vi.fn(), create: vi.fn(), read: vi.fn(), remove: vi.fn(), bound: [] as unknown[], filters: [] as unknown[][],
}));
vi.mock("./data", () => ({
  contentError: (error: unknown) => { if (error) throw error; },
  contentCaller: async () => ({ db: { rpc: mocks.rpc, from: () => {
    const chain = { select: () => chain, eq: () => chain, is: () => chain, single: async () => ({ data: mocks.later.shift() ?? mocks.asset, error: null }) };
    return chain;
  } } }),
}));
vi.mock("./media", () => ({
  synchronizeVideo: vi.fn(),
  mediaAdmin: () => ({ from: () => ({ update: (values: unknown) => {
    const chain: Record<string, unknown> = {};
    for (const name of ["eq", "neq", "is"]) chain[name] = (...args: unknown[]) => { mocks.filters.push([name, ...args]); return chain; };
    chain.select = async () => ({ data: mocks.bound, error: null });
    mocks.filters.push(["update", values]);
    return chain;
  } }) }),
}));
vi.mock("@/lib/video/bunny", async (original) => ({
  ...(await original<typeof import("@/lib/video/bunny")>()),
  createVideo: mocks.create, readVideo: mocks.read, deleteVideo: mocks.remove,
  uploadTicket: (guid: string) => ({ endpoint: "https://video.bunnycdn.com/tusupload", headers: { VideoId: guid }, expiresAt: 1 }),
}));
import { startUpload } from "./uploads.server";

const input = { academyId: ACADEMY, lessonId: LESSON, assetId: ASSET, name: "intro.mp4", mime: "video/mp4", size: 1000, kind: "video" };
beforeEach(() => {
  vi.clearAllMocks(); mocks.filters = []; mocks.later = []; mocks.bound = [{ id: ASSET }];
  mocks.rpc.mockResolvedValue({ error: null }); mocks.create.mockResolvedValue(NEW); mocks.remove.mockResolvedValue(undefined);
  mocks.asset = { id: ASSET, status: "uploading", provider_asset_id: null, deletion_token: null };
});

describe("video upload registration", () => {
  it("creates one provider video, binds it and returns its TUS credentials", async () => {
    expect(await startUpload(input)).toEqual({ assetId: ASSET, path: null, upload: expect.objectContaining({ headers: { VideoId: NEW } }) });
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(ASSET);
    expect(mocks.filters).toContainEqual(["update", { provider_asset_id: NEW, playback_id: null, duration_seconds: null, status: "uploading" }]);
    expect(mocks.filters).toContainEqual(["is", "provider_asset_id", null]);
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });

  it("re-signs the same video while it still waits for bytes, so a retry resumes", async () => {
    mocks.asset.provider_asset_id = OLD; mocks.read.mockResolvedValue({ guid: OLD, status: 0 });
    expect((await startUpload(input)).upload).toMatchObject({ headers: { VideoId: OLD } });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("never uploads twice once the provider has the bytes", async () => {
    mocks.asset.provider_asset_id = OLD; mocks.read.mockResolvedValue({ guid: OLD, status: 2 });
    expect((await startUpload(input)).upload).toBeNull();
    mocks.asset.status = "ready";
    expect((await startUpload(input)).upload).toBeNull();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("replaces a failed or vanished video and removes the old one", async () => {
    mocks.asset.provider_asset_id = OLD; mocks.read.mockResolvedValue(null);
    expect((await startUpload(input)).upload).toMatchObject({ headers: { VideoId: NEW } });
    expect(mocks.filters).toContainEqual(["eq", "provider_asset_id", OLD]);
    expect(mocks.remove).toHaveBeenCalledWith(OLD);
  });

  it("discards its own video when a parallel retry bound another first", async () => {
    mocks.bound = []; mocks.read.mockResolvedValue({ guid: OLD, status: 0 });
    mocks.later = [{ ...mocks.asset }, { provider_asset_id: OLD }];
    expect((await startUpload(input)).upload).toMatchObject({ headers: { VideoId: OLD } });
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(NEW);
  });

  it("deletes the new video when authority is lost during the provider call", async () => {
    mocks.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: new Error("forbidden") });
    await expect(startUpload(input)).rejects.toThrow("forbidden");
    expect(mocks.remove).toHaveBeenCalledWith(NEW);
    expect(mocks.filters).toEqual([]);
  });

  it("does not contact the provider for documents", async () => {
    mocks.asset = { ...mocks.asset, kind: "document", storage_path: "a/b.pdf" };
    expect(await startUpload({ ...input, kind: "document", mime: "application/pdf" })).toEqual({ assetId: ASSET, path: "a/b.pdf", upload: null });
    expect(mocks.create).not.toHaveBeenCalled(); expect(mocks.read).not.toHaveBeenCalled();
  });
});
