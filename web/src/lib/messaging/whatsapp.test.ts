import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

import { inboundTexts, sendTemplate, statusEvents, validSignature, whatsappConfig, whatsappInboundConfig, whatsappWebhookConfig } from "./whatsapp";

const templates = JSON.stringify(Object.fromEntries(["absence", "absence_correction", "recovery", "result", "result_correction"]
  .map(kind => [kind, { name: `edra_parent_${kind}`, language: "ar" }])));
const env = {
  WHATSAPP_PARENT_MODE: "test", WHATSAPP_PARENT_PHONE_NUMBER_ID: "123", WHATSAPP_PARENT_ACCESS_TOKEN: "token",
  WHATSAPP_APP_SECRET: "secret", WHATSAPP_WEBHOOK_VERIFY_TOKEN: "verify", WHATSAPP_PARENT_TEMPLATES: templates,
  WHATSAPP_PARENT_TEST_RECIPIENTS: "+201012345678",
};
const config = whatsappConfig(env)!;
const template = config.templates.absence;
const reply = (status: number, body: unknown) => vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe("whatsappConfig", () => {
  it("requires a mode, credentials, every template and test recipients in test mode", () => {
    expect(config).toMatchObject({ mode: "test", testRecipients: ["+201012345678"], graphApiVersion: "v23.0" });
    expect(whatsappConfig({ ...env, WHATSAPP_PARENT_MODE: undefined })).toBeNull();
    expect(whatsappConfig({ ...env, WHATSAPP_APP_SECRET: "" })).toBeNull();
    expect(whatsappConfig({ ...env, WHATSAPP_PARENT_TEMPLATES: JSON.stringify({ absence: { name: "x", language: "ar" } }) })).toBeNull();
    expect(whatsappConfig({ ...env, WHATSAPP_PARENT_TEST_RECIPIENTS: "" })).toBeNull();
    expect(whatsappConfig({ ...env, WHATSAPP_PARENT_MODE: "live", WHATSAPP_PARENT_TEST_RECIPIENTS: "" })?.testRecipients).toBeNull();
  });
});

describe("sendTemplate", () => {
  it("sends a template with the attempt id as callback data", async () => {
    const send = reply(200, { messages: [{ id: "wamid.1" }] });
    await expect(sendTemplate(config, "+201012345678", template, ["Sara", "Academy"], "attempt-1", send)).resolves.toEqual({ outcome: "accepted", providerMessageId: "wamid.1" });
    const [url, init] = send.mock.calls[0];
    expect(url).toBe("https://graph.facebook.com/v23.0/123/messages");
    const body = JSON.parse(String(init!.body));
    expect(body).toMatchObject({ to: "201012345678", biz_opaque_callback_data: "attempt-1", template: { name: "edra_parent_absence", language: { code: "ar" } } });
    expect(body.template.components[0].parameters).toEqual([{ type: "text", text: "Sara" }, { type: "text", text: "Academy" }]);
  });

  it("classifies outcomes without assuming an unknown result was unsent", async () => {
    expect(await sendTemplate(config, "+201012345678", template, [], "a", vi.fn<typeof fetch>().mockRejectedValue(new Error("reset")))).toMatchObject({ outcome: "uncertain" });
    expect(await sendTemplate(config, "+201012345678", template, [], "a", reply(503, {}))).toMatchObject({ outcome: "uncertain" });
    expect(await sendTemplate(config, "+201012345678", template, [], "a", reply(200, {}))).toMatchObject({ outcome: "uncertain" });
    expect(await sendTemplate(config, "+201012345678", template, [], "a", reply(429, {}))).toMatchObject({ outcome: "retry" });
    expect(await sendTemplate(config, "+201012345678", template, [], "a", reply(400, { error: { code: 131056, message: "pair rate" } }))).toMatchObject({ outcome: "retry", errorCode: "131056" });
    expect(await sendTemplate(config, "+201012345678", template, [], "a", reply(400, { error: { code: 132001, message: "template missing" } })))
      .toEqual({ outcome: "failed", errorCode: "132001", errorDetail: "template missing" });
  });
});

describe("webhooks", () => {
  it("verifies the raw-body signature", () => {
    const body = '{"entry":[]}';
    const signature = `sha256=${createHmac("sha256", "secret").update(body).digest("hex")}`;
    expect(validSignature("secret", body, signature)).toBe(true);
    expect(validSignature("secret", `${body} `, signature)).toBe(false);
    expect(validSignature("other", body, signature)).toBe(false);
    expect(validSignature("secret", body, null)).toBe(false);
  });

  it("extracts status events and ignores everything else", () => {
    const attempt = "6f1d2c3b-1111-4222-8333-444455556666";
    const events = statusEvents({ entry: [{ changes: [
      { value: { statuses: [
        { id: "wamid.1", status: "delivered", biz_opaque_callback_data: attempt },
        { id: "wamid.2", status: "failed", errors: [{ code: 131026, title: "Undeliverable" }] },
        { id: "wamid.3", status: "deleted" },
      ] } },
      { value: { messages: [{ id: "inbound" }] } },
    ] }] });
    expect(events).toEqual([
      { eventKey: "wamid.1:delivered", providerMessageId: "wamid.1", attemptId: attempt, status: "delivered", errorCode: null, errorDetail: null },
      { eventKey: "wamid.2:failed", providerMessageId: "wamid.2", attemptId: null, status: "failed", errorCode: "131026", errorDetail: "Undeliverable" },
    ]);
    expect(statusEvents(null)).toEqual([]);
  });

  it("extracts inbound text messages with the receiving number id", () => {
    const payload = { entry: [{ changes: [
      { field: "messages", value: { metadata: { phone_number_id: "555" }, messages: [
        { id: "wamid.in1", from: "201012345678", timestamp: "1765540800", type: "text", text: { body: "Confirm my Edra account: EDRA-A-ABCDEFGHJKLM" } },
        { id: "wamid.in2", from: "201012345678", timestamp: "1765540800", type: "image", image: {} },
        { id: "wamid.in3", from: "+201012345678", timestamp: "1765540800", type: "text", text: { body: "x" } },
        { id: "wamid.in4", from: "201012345678", timestamp: "soon", type: "text", text: { body: "x" } },
      ] } },
      { field: "messages", value: { messages: [{ id: "wamid.in5", from: "201012345678", timestamp: "1", type: "text", text: { body: "no metadata" } }] } },
      { field: "account_update", value: { metadata: { phone_number_id: "555" }, messages: [{ id: "wamid.in6", from: "201012345678", timestamp: "1", type: "text", text: { body: "x" } }] } },
    ] }] };
    expect(inboundTexts(payload)).toEqual([{
      messageId: "wamid.in1", phoneNumberId: "555", from: "201012345678", sentAt: new Date(1765540800_000), body: "Confirm my Edra account: EDRA-A-ABCDEFGHJKLM",
    }]);
    expect(statusEvents(payload)).toEqual([]);
    expect(inboundTexts({ entry: "x" })).toEqual([]);
  });
});

describe("webhook and inbound configuration", () => {
  it("needs only the app secret and verify token, independent of parent dispatch", () => {
    expect(whatsappWebhookConfig({ WHATSAPP_APP_SECRET: "secret", WHATSAPP_WEBHOOK_VERIFY_TOKEN: "verify" })).toEqual({ appSecret: "secret", verifyToken: "verify" });
    expect(whatsappWebhookConfig({ WHATSAPP_APP_SECRET: "secret" })).toBeNull();
    expect(whatsappWebhookConfig({ WHATSAPP_WEBHOOK_VERIFY_TOKEN: "verify" })).toBeNull();
  });

  it("requires the receiving phone number id and its wa.me number", () => {
    expect(whatsappInboundConfig({ WHATSAPP_VERIFICATION_PHONE_NUMBER_ID: "555", WHATSAPP_VERIFICATION_NUMBER: "+201000000000" })).toEqual({ phoneNumberId: "555", number: "201000000000" });
    expect(whatsappInboundConfig({ WHATSAPP_VERIFICATION_PHONE_NUMBER_ID: "555" })).toBeNull();
    expect(whatsappInboundConfig({ WHATSAPP_VERIFICATION_PHONE_NUMBER_ID: "abc", WHATSAPP_VERIFICATION_NUMBER: "201000000000" })).toBeNull();
    expect(whatsappInboundConfig({ WHATSAPP_VERIFICATION_PHONE_NUMBER_ID: "555", WHATSAPP_VERIFICATION_NUMBER: "0100" })).toBeNull();
  });
});
