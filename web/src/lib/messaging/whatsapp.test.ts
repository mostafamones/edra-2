import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

import {
  checkAccount, inboundTexts, listTemplates, sendDirect, sendTemplate, statusEvents, templateStatusEvents, validSignature, whatsappConfig,
  whatsappInboundConfig, whatsappWebhookConfig,
} from "./whatsapp";

const env = {
  WHATSAPP_PARENT_MODE: "test", WHATSAPP_PARENT_PHONE_NUMBER_ID: "123", WHATSAPP_PARENT_ACCESS_TOKEN: "token",
  WHATSAPP_APP_SECRET: "secret", WHATSAPP_WEBHOOK_VERIFY_TOKEN: "verify",
  WHATSAPP_PARENT_TEST_RECIPIENTS: "+201012345678",
};
const config = whatsappConfig(env)!;
const template = { name: "edra_parent_absence", language: "ar" };
const reply = (status: number, body: unknown) => vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe("whatsappConfig", () => {
  it("requires a mode, credentials and test recipients in test mode", () => {
    expect(config).toMatchObject({ mode: "test", testRecipients: ["+201012345678"], graphApiVersion: "v23.0", businessAccountId: null });
    expect(whatsappConfig({ ...env, WHATSAPP_PARENT_BUSINESS_ACCOUNT_ID: "987" })?.businessAccountId).toBe("987");
    expect(whatsappConfig({ ...env, WHATSAPP_PARENT_MODE: undefined })).toBeNull();
    expect(whatsappConfig({ ...env, WHATSAPP_APP_SECRET: "" })).toBeNull();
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

  it("names each parameter of a named-parameter template", async () => {
    const send = reply(200, { messages: [{ id: "wamid.2" }] });
    await sendTemplate(config, "+201012345678", template, { student: "Sara", academy: "Academy" }, "attempt-2", send);
    expect(JSON.parse(String(send.mock.calls[0][1]!.body)).template.components[0].parameters)
      .toEqual([{ type: "text", parameter_name: "student", text: "Sara" }, { type: "text", parameter_name: "academy", text: "Academy" }]);
  });

  it("classifies outcomes without assuming an unknown result was unsent", async () => {
    expect(await sendTemplate(config, "+201012345678", template, [], "a", vi.fn<typeof fetch>().mockRejectedValue(new Error("reset")))).toMatchObject({ outcome: "uncertain" });
    expect(await sendTemplate(config, "+201012345678", template, [], "a", reply(503, {}))).toMatchObject({ outcome: "uncertain" });
    expect(await sendTemplate(config, "+201012345678", template, [], "a", reply(200, {}))).toMatchObject({ outcome: "uncertain" });
    expect(await sendTemplate(config, "+201012345678", template, [], "a", reply(429, {}))).toMatchObject({ outcome: "retry" });
    expect(await sendTemplate(config, "+201012345678", template, [], "a", reply(400, { error: { code: 131056, message: "pair rate" } }))).toMatchObject({ outcome: "retry", errorCode: "131056" });
    expect(await sendTemplate(config, "+201012345678", template, [], "a", reply(400, { error: { code: 132001, message: "template missing" } })))
      .toEqual({ outcome: "failed", errorCode: "132001", errorDetail: "template missing", block: "template" });
    expect(await sendTemplate(config, "+201012345678", template, [], "a", reply(401, { error: { code: 190, message: "expired" } }))).toMatchObject({ outcome: "failed", block: "connection" });
    expect(await sendTemplate(config, "+201012345678", template, [], "a", reply(400, { error: { code: 131026, message: "undeliverable" } }))).not.toHaveProperty("block");
  });
});

describe("sendDirect", () => {
  it("sends utility text without a template and reports a missing Direct Send", async () => {
    const send = reply(200, { messages: [{ id: "wamid.d" }] });
    await expect(sendDirect(config, "+201012345678", "Hello", "attempt-2", send)).resolves.toEqual({ outcome: "accepted", providerMessageId: "wamid.d" });
    expect(JSON.parse(String(send.mock.calls[0][1]!.body))).toMatchObject({ type: "text", text: { body: "Hello" }, category: "utility", biz_opaque_callback_data: "attempt-2" });
    const rejected = reply(400, { error: { code: 100, message: "(#100) Invalid parameter", error_data: { details: "The 'category' value requires Direct Send, which isn't enabled for this account." } } });
    expect(await sendDirect(config, "+201012345678", "Hello", "a", rejected)).toMatchObject({ outcome: "failed", errorCode: "100", block: "direct_send" });
  });
});

describe("account reads", () => {
  const sender = { phoneNumberId: "123", accessToken: "token", graphApiVersion: "v23.0" };
  const route = (routes: Record<string, unknown>) => vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = new URL(String(input));
    const key = Object.keys(routes).find(path => url.pathname.endsWith(path));
    return new Response(JSON.stringify(key ? routes[key] : { error: { code: 100, message: "unknown" } }), { status: key ? 200 : 400 });
  });

  it("checks the number belongs to the account and signs reads with the app secret", async () => {
    const send = route({ "/123": { display_phone_number: "+20 10 1234 5678", verified_name: "Academy", quality_rating: "GREEN" },
      "/987/phone_numbers": { data: [{ id: "123" }] }, "/debug_token": { data: { expires_at: 0 } } });
    await expect(checkAccount(sender, "987", "secret", send)).resolves.toEqual({ ok: true, data: {
      displayPhone: "+20 10 1234 5678", verifiedName: "Academy", quality: "GREEN", tokenExpiresAt: null } });
    expect(new URL(String(send.mock.calls[0][0])).searchParams.get("appsecret_proof")).toBe(createHmac("sha256", "secret").update("token").digest("hex"));
    const other = route({ "/123": {}, "/987/phone_numbers": { data: [{ id: "999" }] } });
    await expect(checkAccount(sender, "987", null, other)).resolves.toMatchObject({ ok: false, code: "phone_not_in_account", connection: true });
    await expect(checkAccount(sender, "987", null, vi.fn<typeof fetch>().mockRejectedValue(new Error("down")))).resolves.toMatchObject({ ok: false, code: "network", connection: false });
  });

  it("normalizes templates: positional parameters and send-time extras", async () => {
    const send = route({ "/987/message_templates": { data: [
      { name: "absence_a", language: "ar", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Hi {{1}} at {{2}} {{3}} on {{4}}." }] },
      { name: "named", language: "en", status: "APPROVED", category: "UTILITY", parameter_format: "NAMED", components: [{ type: "BODY", text: "Hi {{student}}." }] },
      { name: "media", language: "en", status: "PAUSED", category: "UTILITY", components: [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "x {{1}} y" }] },
    ] } });
    const result = await listTemplates(sender, "987", null, send);
    expect(result.ok && result.data.map(entry => [entry.name, entry.status, entry.bodyParameters, entry.needsExtraParameters])).toEqual([
      ["absence_a", "APPROVED", [1, 2, 3, 4], false], ["named", "APPROVED", null, false], ["media", "PAUSED", [1], true],
    ]);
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

  it("extracts template status changes", () => {
    expect(templateStatusEvents({ entry: [{ changes: [
      { field: "message_template_status_update", value: { event: "PAUSED", message_template_name: "absence_a", message_template_language: "ar", reason: "NONE" } },
      { field: "messages", value: { statuses: [] } },
    ] }] })).toEqual([{ name: "absence_a", language: "ar", event: "PAUSED", reason: null }]);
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
