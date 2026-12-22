# Local agent CLI

Trusted agents on the developer's machine verify their work in the running local Edra app as generated staff and student identities of registered, ready synthetic academies in the configured cloud development project. Product scope: [Local agent verification](../product/domains/development-tools.md#local-agent-verification). Agent workflow: the `test-edra` skill (`.claude/skills/test-edra/SKILL.md`, mirrored in `.agents/skills/test-edra/SKILL.md`).

A task assignment authorizes the ordinary synthetic UI actions needed to verify that task. Each identity has its normal product permissions. Persisted fixture preparation stays under the [developer data CLI](dev-data-cli.md) and its explicit-request rule.

## How it works

- **Runner authorization (once).** `npm run dev:agent -- authorize` prints a consent URL on the local staff app. The allowlisted developer opens it in **their own** browser, signs in and selects **Authorize**. The browser returns a single-use code to `http://127.0.0.1:51235/callback`. The CLI redeems it with its PKCE verifier (S256) for an opaque runner token.
- **Credential.** The token is stored only in `~/.config/edra/dev-agent.json` (`$XDG_CONFIG_HOME/edra/…`), with mode `0600` in a `0700` directory outside every checkout. It is never printed, passed as an argument or read from the environment. The database stores only hashes.
- **Authority.** The runner is bound to the developer and the configured project (`EDRA_DEV_PROJECT_REF`). It lasts at most 30 days and holds no developer session. Every command rechecks that the runner is unrevoked and unexpired, the developer is still in `EDRA_DEV_DEVELOPER_IDS` and the registry and is not a generated account, and the academy is a ready run of that developer in that project. Ordinary academy owners and generated identities cannot authorize a runner.
- **Sessions.** `open` signs in one generated staff or student account with an ordinary password session, the same way Developer mode does. It returns a single-use handoff URL that expires after two minutes. Opening that URL in a browser signs it in and redirects it to the ordinary product URL, so normal portal routing, cookies, refresh and RLS apply. A session has application authority (`edra_auth.session_allowed()`) only while it is unended and unexpired, at most two hours. Its runner must also be live, the run ready and the account still a loaded account of that run. Each `open` creates an independent session; several personas can be active at once in separate browser contexts. A runner may hold eight live sessions.
- **Browser isolation.** The handoff refuses a browser that holds any other Edra identity: the developer's own session, another account or an active Developer mode control. It does so without using the code. An earlier agent session in the same browser context is replaced and ended. Staff and student hosts share one cookie (`edra.localhost`), so one browser context holds one identity. Use one context per concurrent persona.
- **Local only.** All endpoints exist only when Developer mode is configured (non-production, `EDRA_DEV_MODE_ENABLED=true`, matching project, service key and encryption key) **and** the request comes to the local `http://app.edra.localhost:300x` staff origin. Tunnel hosts, HTTPS deployments and production return 404. The CLI refuses every other origin.
- **Revocation.** `revoke` ends every session of the runner in the same database statement, so protected product operations fail immediately. It then signs the sessions out at Auth and deletes the local credential. Removing the developer from the allowlist or an expired runner also ends authority. Developer mode controls and the developer's own sessions are unaffected.

## Prerequisites

- `web/.env.local` with the Developer mode configuration ([development tools](../product/domains/development-tools.md#developer-mode)) and the developer in `EDRA_DEV_DEVELOPER_IDS`.
- The repository migrations applied to the development project (`20261218120000_dev_agent_sessions.sql`).
- A registered ready synthetic academy (`npm run dev:academy -- inspect …`).

## Commands

Run from `web/`. Output is JSON on stdout; messages go to stderr. Exit codes: `0` ok, `1` refused by Edra, `2` usage, `3` authorization needed, `4` Edra unreachable. Every command accepts `--origin http://app.edra.localhost:300x` (default: the origin used to authorize). Owner-supplied staff or student URLs such as `http://learn.edra.localhost:3001/code` are accepted and mapped to that port's staff origin.

| Command | Purpose |
| --- | --- |
| `discover [--origin URL]` | Probe ports 3000–3004 for Edra servers. Reports each server's checkout (from the listening Vite process) and whether it is this checkout and has the agent API. Recommends `reuse` (preferring this checkout) or `start`. |
| `server [--own-checkout]` | Reuse a running Edra server. When none runs, start `npm run dev` from this checkout (detached; log in `~/.local/state/edra/`) and wait until its login page renders. A per-user lock prevents duplicate concurrent startups. `--own-checkout` starts this checkout on the next free port when only another checkout is serving. Use it only when the task's edits must be proven. |
| `authorize [--label TEXT] [--no-open]` | One-time developer consent (waits up to 30 minutes). |
| `status` | Runner label, expiry, project and portal origins. |
| `academies` | Registered ready synthetic academies with recipe, ready/refresh time and generated staff/student counts, including older recipes. |
| `personas --academy SLUG [--role ROLE] [--search TEXT] [--limit N]` | Generated staff (current role and display name) and linked students (record ID, participation type, and `shared`/`academies` for multi-academy synthetic students), most active students first. |
| `open --academy SLUG --persona REF [--path /…] [--minutes N] [--launch] [--profile NAME]` | Open a new independent session. `REF`: `owner`, `head_admin`, `admin`, `instructor[:N]`, `student[:N]`, `shared[:N]` (multi-academy synthetic student), a logical ID (`account:staff:…`) or a student record UUID. `--path` is a path on the persona's portal (staff app or student portal). `--launch` opens the handoff in a dedicated persistent Chromium profile (`~/.local/state/edra/agent-browser/NAME`). |
| `sessions` | This runner's sessions of the last day (live, ended, redeemed). |
| `end SESSION_ID` | End one session now. |
| `revoke` | Revoke the runner, end all of its sessions and delete the credential. |

`handoffUrl` contains a single-use code. It signs in only a generated synthetic identity and never the developer. Open it immediately in the agent's own browser context and do not paste it into reports. Report the ordinary `url` instead.

### Errors

`unauthorized` (no, expired or revoked runner, or developer access removed: run `authorize` again), `run_unavailable` (not a ready academy of this developer), `invalid_target` (not a loaded generated account of that academy), `invalid_path`, `limit`, `already_redeemed` (a retried `open` whose handoff was already used: run `open` again), `sign_in_failed`, `agent_api_unavailable` (the server is a different checkout without this feature), `unreachable`. Handoff pages answer `409` for a browser holding another identity, `410` for a used or expired code and `502` if cookies could not be set. In the `502` case the session is ended, so run `open` again.

Retries: a lost `open` response is retried with the same request ID and reissues a fresh handoff for the same unredeemed session instead of minting another. Concurrent identical requests produce one session.

## Browsers

- **T3 Code:** use preview tabs with the `incognito` profile, opened with `reuseExistingTab: false`. Each incognito tab has its own cookie jar, so a staff and a student persona can run side by side while the owner inspects both tabs. Never use the `default` profile for agent sessions; it holds the owner's logins. If the T3 browser reports missing libraries on Linux, run the `t3 browser setup` command it prints.
- **Desktop:** use `open … --launch [--profile staff|student]` for a persistent, inspectable dedicated profile.
- **Playwright (repeatable scenarios):** create a fresh `browser.newContext()` per persona, run `npm run dev:agent -- open …` and `page.goto(handoffUrl)`. Keep scenarios in the existing Playwright configurations; agent sessions do not replace the CI suites or approved visual baselines.

## Worked example

```bash
npm run dev:agent -- discover                         # which server and checkout; reuse or start
npm run dev:agent -- server                           # starts npm run dev only if no Edra server runs
npm run dev:agent -- authorize                        # once; the developer consents in their own browser
npm run dev:agent -- academies
npm run dev:agent -- personas --academy code --role instructor
npm run dev:agent -- open --academy code --persona instructor --path /code/students
npm run dev:agent -- personas --academy code --role student --limit 5
npm run dev:agent -- open --academy code --persona <studentRecordId>
npm run dev:agent -- sessions
npm run dev:agent -- revoke                           # when the developer wants all agent access ended
```

Open each `handoffUrl` in its own incognito tab or browser context. The instructor lands on the student directory, and the student lands on the student portal home of the academy.

## Fixture preparation

Prefer existing realistic records and ordinary product actions performed as the persona. When a scenario needs state that ordinary actions cannot create, use a supported [developer data script](dev-data-cli.md) under that CLI's own grant, and only when the owner explicitly asked for that data change. Concurrent scenarios must target different synthetic records. The data CLI refuses stale versions (`conflict`), a run being refreshed (`busy`) and reused keys with different input (`idempotency_conflict`). Product actions use the domain's own version checks. Never reset or regenerate an academy for verification. Historical records and external delivery suppression stay as the synthetic run defines them.

## Verification evidence

- Unit: `npx vitest run src/modules/development/agent` (local-only gating, consent, PKCE exchange, revocation and provider sign-out, de-allowlisted runners, foreign academies and personas, path confinement, minting, retry reissue, refused-record sign-out, failed sign-in, handoff isolation, replacement, partial cookie failure) and `npm run test:dev-agent` (origin refusal, credential file mode, server choice and wrong-checkout limits, persona resolution).
- Database (disposable GitHub Actions instance): `npm run test:db -- dev_agent_sessions` (privileges, consent refusals, single-use exchange, runs of the developer only, session open refusals, request-key duplicates, the eight-session limit, single-use and reissued handoffs, `session_allowed` under expiry, end, removed access, non-ready runs and revocation, ordinary sessions unaffected).
