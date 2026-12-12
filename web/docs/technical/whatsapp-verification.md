# WhatsApp verification (inbound) setup

Inbound-first signup and parent contact confirmation by a message the person sends to Edra from their own WhatsApp number. Edra sends nothing, so neither flow needs an approved outbound authentication template. Code and rules: [verification module](../../src/modules/verification/README.md). This guide is setup only; it does not assert that any environment has been configured or verified against Meta.

## Meta configuration

1. In the Meta app that owns Edra's WhatsApp Business Account, choose the business number that receives verification messages. It may be the parent-message sender or a separate number. Record its **Phone number ID** (WhatsApp → API Setup) and its full international number.
2. Under WhatsApp → Configuration → Webhook, set the callback URL to `https://<app origin>/api/webhooks/whatsapp` and the Verify token to the value of `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. Verify and save; the GET handshake needs only the verify token.
3. Subscribe the webhook to the `messages` field. That field carries both inbound messages and the existing parent-message statuses.
4. The webhook is per app. If the verification number belongs to a different app or WABA, subscribe that app as well and give it the same callback; signatures use `WHATSAPP_APP_SECRET`, so both apps must share it, otherwise use the same app.

## Worker configuration (server-only)

Set with `npx wrangler secret put NAME` from `web/` (or in `web/.env.local` for local development):

| Name | Value |
| --- | --- |
| `WHATSAPP_APP_SECRET` | The Meta app's App Secret (App settings → Basic). Verifies `X-Hub-Signature-256` on POST. |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | A random string you choose; must equal the Verify token entered in Meta. |
| `WHATSAPP_VERIFICATION_PHONE_NUMBER_ID` | Phone number ID of the receiving business number. Inbound messages to any other ID are ignored. |
| `WHATSAPP_VERIFICATION_NUMBER` | The same number as international digits (for example `201000000000`, a leading `+` is accepted). Used to build `https://wa.me/<number>?text=…`. |
| `WHATSAPP_SIGNUP_VERIFICATION` | Optional. Empty: inbound verification whenever the two values above are set, otherwise the legacy outbound code. `code`: always the legacy outbound code for both signup and parent setup. `inbound`: inbound only; signup reports unavailable if the verification number is missing. |
| `SUPABASE_SERVICE_ROLE_KEY` | Already required; the webhook and challenge functions run as `service_role`, and inbound signup creates accounts with the Auth admin API. |

The webhook is enabled by the first two values alone; parent-message dispatch (`WHATSAPP_PARENT_*`) is no longer needed to receive webhooks. Inbound verification is enabled only when the verification number values are also set; otherwise the setup screen hides the parent link and signup uses the legacy outbound code unchanged. No outbound token or template is needed: Edra does not reply.

### Supabase Auth with inbound signup

- Inbound signup never calls `auth.signUp`, so the Send SMS Hook is not involved and its failures (for example Meta rejecting the authentication template) no longer block account creation. Accounts are created with `phone_confirm` by the Worker's service-role admin client after the message arrives.
- Keep the phone provider enabled (password sign-in needs it) and phone confirmation enabled. Admin-created accounts are not affected by "Allow new users to sign up"; turning public signup off additionally stops direct `signUp` calls against the Auth API from creating unconfirmed placeholder accounts. Leave it on while `WHATSAPP_SIGNUP_VERIFICATION=code` (or any deployment relying on the outbound code) is in use.
- An unconfirmed account already holding the number (an abandoned code signup or a pre-registration by someone who never proved the number) is taken over by whoever proves the number, with its sessions revoked; a confirmed account is never changed, and an unconfirmed account that has signed in or has an email is refused.
- Still outbound: password recovery, account phone changes and the parent code option send codes through the Send SMS Hook/Edge Functions. Where Meta rejects authentication messages these fail as before; signup and parent confirmation by link do not depend on them.

Apply migration `20261218120000_whatsapp_inbound_verification.sql` with the matching application build (routine, non-destructive: two new tables and service-role functions). The database functions never write `auth.users` (the Worker does, through the Auth admin API); they only delete the `auth.sessions`/`auth.refresh_tokens` rows of a taken-over unconfirmed account.

## Development

Real verification needs a phone that can send WhatsApp messages from the number being verified. Synthetic development numbers cannot send messages, and the outbound development routing (`WHATSAPP_DEVELOPMENT_MODE`) and synthetic-recipient registry do not apply to inbound messages.

To exercise the flows against the local app (`npm run dev`) without a phone, deliver a correctly signed webhook to it yourself. This writes to the configured development project, so run it only for a verification you started yourself or that the owner requested:

```sh
# Start the signup or parent link in the browser, copy the prefilled text from the wa.me link, then:
npm run dev:whatsapp-inbound -- --from 201012345678 --text "Create my Edra account with this number: EDRA-A-XXXXXXXXXXXX"
# Inspect the payload without sending:
npm run dev:whatsapp-inbound -- --from 201012345678 --text "…" --dry-run
```

The script reads `WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFICATION_PHONE_NUMBER_ID` from `web/.env.local`, accepts only local `http` origins (`--origin`, default `http://app.edra.localhost:3000`) and prints the HTTP status. Repeat with the same `--message-id` to observe idempotent redelivery. `--from` must be the exact number under verification.

## Release checks

With controlled phones on the selected deployment: confirm the GET handshake in Meta; sign up through `/auth/signup` and complete it by sending the prefilled message, then sign out and sign in with the chosen password; check that a message from a different phone is refused; start two signups for the same number from two browsers, send only one browser's message and check the other cannot complete; confirm a parent by link from the parent's phone and check only that student's setup changes; confirm parent-message statuses are still recorded.
