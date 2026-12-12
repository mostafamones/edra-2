#!/usr/bin/env node
// Development only: deliver a signed inbound WhatsApp text to the LOCAL Edra webhook, as Meta would,
// so the wa.me verification flows can be exercised without a real phone. It signs with
// WHATSAPP_APP_SECRET and addresses WHATSAPP_VERIFICATION_PHONE_NUMBER_ID from web/.env.local, and it
// refuses any non-localhost origin. The local app writes to the configured development project, so
// run it only for a verification you started yourself (see docs/technical/whatsapp-verification.md).
//
//   npm run dev:whatsapp-inbound -- --from 201012345678 --text "Create my Edra account with this number: EDRA-A-…"
//     [--origin http://app.edra.localhost:3000] [--message-id wamid.dev.<id>] [--phone-number-id <id>] [--dry-run]
import { createHmac, randomUUID } from "node:crypto";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    from: { type: "string" }, text: { type: "string" }, origin: { type: "string", default: "http://app.edra.localhost:3000" },
    "message-id": { type: "string" }, "phone-number-id": { type: "string" }, "dry-run": { type: "boolean", default: false },
  },
});

const fail = (message, code = 2) => { console.error(`whatsapp-inbound: ${message}`); process.exit(code); };
const secret = process.env.WHATSAPP_APP_SECRET;
const phoneNumberId = values["phone-number-id"] ?? process.env.WHATSAPP_VERIFICATION_PHONE_NUMBER_ID;
if (!values.from || !/^[1-9]\d{7,14}$/.test(values.from)) fail("--from must be the sender's international digits, for example 201012345678");
if (!values.text) fail("--text is required");
if (!secret) fail("WHATSAPP_APP_SECRET is not set in web/.env.local");
if (!phoneNumberId) fail("WHATSAPP_VERIFICATION_PHONE_NUMBER_ID is not set (or pass --phone-number-id)");

let origin;
try { origin = new URL(values.origin); } catch { fail("--origin is not a URL"); }
if (origin.protocol !== "http:" || !(origin.hostname === "localhost" || origin.hostname === "127.0.0.1" || origin.hostname.endsWith(".localhost"))) {
  fail("only a local http origin is allowed");
}

const body = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [{ id: "dev", changes: [{ field: "messages", value: {
    messaging_product: "whatsapp",
    metadata: { display_phone_number: "dev", phone_number_id: phoneNumberId },
    contacts: [{ profile: { name: "Dev sender" }, wa_id: values.from }],
    messages: [{ id: values["message-id"] ?? `wamid.dev.${randomUUID()}`, from: values.from, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: values.text } }],
  } }] }],
});
const signature = `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;

if (values["dry-run"]) {
  console.log(JSON.stringify({ url: new URL("/api/webhooks/whatsapp", origin).href, body: JSON.parse(body) }, null, 2));
  process.exit(0);
}

try {
  const response = await fetch(new URL("/api/webhooks/whatsapp", origin), {
    method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": signature }, body,
  });
  console.log(JSON.stringify({ status: response.status }));
  process.exit(response.ok ? 0 : 1);
} catch (error) {
  fail(`could not reach ${origin.origin}: ${error instanceof Error ? error.message : error}`, 4);
}
