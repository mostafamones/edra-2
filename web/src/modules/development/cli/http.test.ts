import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

const api = vi.hoisted(() => ({ authenticateCli: vi.fn(), runCommand: vi.fn() }));
vi.mock("./commands", () => ({ catalogue: () => [], runCommand: api.runCommand }));
vi.mock("./grants", () => ({
  authenticateCli: api.authenticateCli, cliConfig: () => ({}), localRequest: () => true,
  readMachineJson: async (request: Request) => JSON.parse(await request.text()),
}));

import { cliCommandsPost } from "./http";

const post = (body: unknown) => new Request("http://app.edra.localhost:3000/api/development/cli/commands", {
  method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", Authorization: "Bearer x" },
});

beforeEach(() => {
  api.authenticateCli.mockReset();
  api.runCommand.mockReset();
});

describe("cliCommandsPost academy selection", () => {
  it("passes the named academy to authentication and runs the command in the resolved context", async () => {
    const context = { grant: { id: "g" } };
    api.authenticateCli.mockResolvedValueOnce({ ok: true, context });
    api.runCommand.mockResolvedValueOnce({ ok: true, data: { done: true } });
    const response = await cliCommandsPost(post({ command: "context", academy: "math" }));
    expect(response.status).toBe(200);
    expect(api.authenticateCli.mock.calls[0][1]).toBe("math");
    expect(api.runCommand).toHaveBeenCalledWith(context, "context", undefined, false);
  });

  it("reports a missing or unavailable academy with the granted list and runs nothing", async () => {
    const academies = [{ id: "a1", slug: "code", name: "Code", runId: "r1" }];
    api.authenticateCli.mockResolvedValueOnce({ ok: false, error: "academy_required", academies });
    const required = await cliCommandsPost(post({ command: "context" }));
    expect(required.status).toBe(400);
    expect(await required.json()).toEqual({ ok: false, error: "academy_required", academies });
    api.authenticateCli.mockResolvedValueOnce({ ok: false, error: "academy_unavailable", academies });
    expect((await cliCommandsPost(post({ command: "context", academy: "other" }))).status).toBe(403);
    api.authenticateCli.mockResolvedValueOnce({ ok: false, error: "unauthorized" });
    expect((await cliCommandsPost(post({ command: "context" }))).status).toBe(401);
    expect(api.runCommand).not.toHaveBeenCalled();
  });

  it("refuses a malformed academy selector before authentication", async () => {
    expect((await cliCommandsPost(post({ command: "context", academy: "" }))).status).toBe(400);
    expect((await cliCommandsPost(post({ command: "context", academy: 5 }))).status).toBe(400);
    expect(api.authenticateCli).not.toHaveBeenCalled();
  });
});
