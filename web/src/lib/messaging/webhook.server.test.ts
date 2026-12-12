import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

import { webhookEvents, webhookVerification } from "./webhook.server";

const config = { appSecret: "secret", verifyToken: "verify" };
const url = "https://app.edra.example/api/webhooks/whatsapp";
const signed = (body: string, secret = "secret") => new Request(url, {
  method: "POST", body, headers: { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` },
});

describe("webhookVerification", () => {
  it("answers the subscription challenge with the webhook token only", async () => {
    const ok = webhookVerification(new Request(`${url}?hub.mode=subscribe&hub.verify_token=verify&hub.challenge=42`), config);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("42");
    expect(webhookVerification(new Request(`${url}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42`), config).status).toBe(403);
    expect(webhookVerification(new Request(`${url}?hub.mode=subscribe&hub.verify_token=verify&hub.challenge=42`), null).status).toBe(403);
  });
});

describe("webhookEvents", () => {
  it("rejects unsigned or wrongly signed bodies before any consumer runs", async () => {
    const consumer = vi.fn().mockResolvedValue(true);
    expect((await webhookEvents(new Request(url, { method: "POST", body: "{}" }), [consumer], config)).status).toBe(401);
    expect((await webhookEvents(signed("{}", "other"), [consumer], config)).status).toBe(401);
    expect((await webhookEvents(signed("{}"), [consumer], null)).status).toBe(503);
    expect((await webhookEvents(signed("not json"), [consumer], config)).status).toBe(400);
    expect(consumer).not.toHaveBeenCalled();
  });

  it("runs every consumer independently and asks for redelivery when any fails", async () => {
    const statuses = vi.fn().mockResolvedValue(true);
    const inbound = vi.fn().mockRejectedValue(new Error("db"));
    expect((await webhookEvents(signed('{"entry":[]}'), [statuses, inbound], config)).status).toBe(500);
    expect(statuses).toHaveBeenCalledWith({ entry: [] });
    expect(inbound).toHaveBeenCalledWith({ entry: [] });
    expect((await webhookEvents(signed('{"entry":[]}'), [statuses, vi.fn().mockResolvedValue(true)], config)).status).toBe(200);
    expect((await webhookEvents(signed('{"entry":[]}'), [statuses, vi.fn().mockResolvedValue(false)], config)).status).toBe(500);
  });
});
