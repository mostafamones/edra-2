import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ verify: vi.fn(), sync: vi.fn() }));
vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/video/bunny", () => ({ validVideoWebhook: mocks.verify, configuredLibraryId: () => process.env.BUNNY_STREAM_LIBRARY_ID ?? "" }));
vi.mock("@/modules/content/server", () => ({ synchronizeProviderVideo: mocks.sync }));
import { POST } from "@/lib/api/adapters/webhooks/bunny/handler.server";

const GUID = "5d0b1c3e-8f2a-4b6c-9d7e-1a2b3c4d5e6f";
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });
const request = (body?: string, headers: Record<string, string> = {}) => new Request("https://example.test/api/webhooks/bunny", { method: "POST", headers, body });

describe("Bunny Stream webhook HTTP boundary", () => {
  it("requires configuration and rejects declared oversized requests", async () => {
    vi.stubEnv("BUNNY_STREAM_READONLY_API_KEY", "");
    expect((await POST(request())).status).toBe(503);
    vi.stubEnv("BUNNY_STREAM_READONLY_API_KEY", "read-only");
    expect((await POST(request(undefined, { "content-length": "1048577" }))).status).toBe(413);
  });

  it("verifies the unmodified body before parsing and synchronizing", async () => {
    vi.stubEnv("BUNNY_STREAM_READONLY_API_KEY", "read-only"); vi.stubEnv("BUNNY_STREAM_LIBRARY_ID", "42");
    const body = `{ "VideoLibraryId": 42, "VideoGuid": "${GUID}", "Status": 3 }`;
    mocks.verify.mockReturnValueOnce(false).mockReturnValueOnce(true);
    expect((await POST(request(body))).status).toBe(401);
    expect(mocks.sync).not.toHaveBeenCalled();
    expect((await POST(request(body, { "x-bunnystream-signature": "sig" }))).status).toBe(204);
    expect(mocks.verify).toHaveBeenLastCalledWith(body, expect.any(Headers), "read-only");
    expect(mocks.sync).toHaveBeenCalledExactlyOnceWith(GUID);
  });

  it("acknowledges events for other libraries and live streams without touching Edra media", async () => {
    vi.stubEnv("BUNNY_STREAM_READONLY_API_KEY", "read-only"); vi.stubEnv("BUNNY_STREAM_LIBRARY_ID", "42");
    mocks.verify.mockReturnValue(true);
    expect((await POST(request(`{"VideoLibraryId":7,"VideoGuid":"${GUID}","Status":3}`))).status).toBe(204);
    expect((await POST(request(`{"VideoLibraryId":42,"VideoGuid":"${GUID}","Status":3,"IsLiveStreamWebhook":true}`))).status).toBe(204);
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("asks Bunny to retry when synchronization fails", async () => {
    vi.stubEnv("BUNNY_STREAM_READONLY_API_KEY", "read-only"); vi.stubEnv("BUNNY_STREAM_LIBRARY_ID", "42");
    mocks.verify.mockReturnValue(true); mocks.sync.mockRejectedValue(new Error("database"));
    expect((await POST(request(`{"VideoLibraryId":42,"VideoGuid":"${GUID}","Status":3}`))).status).toBe(503);
  });
});
