# Edra MCP for AI assistants

Edra serves MCP over Streamable HTTP at `/api/mcp` on its canonical staff HTTPS host. A staff member signs into Edra and approves the connection, which covers every academy where they are staff, including academies joined later. Each request rechecks current memberships and roles. Any standards-based assistant can connect. ChatGPT and Claude are verified by their pinned Client ID Metadata Documents and callbacks, and an operator may register one more verified public client. Other assistants either register themselves (Dynamic Client Registration) or identify themselves with their own Client ID Metadata Document; Edra shows them as unverified. The connection covers every currently active academy where the member is staff. Assistants can call these tools:

| Tool | Behavior |
| --- | --- |
| `list_academies` | Returns each academy where you are staff: name, ID, slug and your role. The server instructions already list up to 25 of them, so assistants rarely need this call. Academy tools take one of these IDs; it is optional when the member is staff at exactly one academy. |
| `get_staff_context` | Returns the staff-visible academy roles, connection capabilities and the current all-academy read scope. |
| `get_academy_overview` | Returns a bounded overview for one academy: the open academic year, its active students (total, in person, online only, in person without a group), active groups and non-archived lessons. Online-only students never belong to groups, so group enrollment sums to in-person students with a group. |
| `search_edra` | Searches student names and lesson titles across the explicitly supplied academy IDs. Results stay grouped by academy and omit contact details. |
| `list_lessons` | Lists lesson titles, IDs, states and draft versions in pages of 20, optionally filtered by title. Keep the search term unchanged when continuing with nextCursor. |
| `get_lesson` | Reads the current draft title, description, version and material names. |
| `update_lesson_draft` | Updates the supplied title or description using the draft's expected version and Edra's normal save operation. It leaves the published version and other draft fields alone. |
| `list_announcements` | Lists announcements you sent, your drafts or ones you received, newest first, filtered by state or text, with a keyset `nextCursor`. |
| `get_announcement` | Reads one announcement: body, audience, recipient counts, version and the actions you may take. |
| `search_announcement_audience` | Finds the grades, groups, sessions, classes, assignments, exams or students you may address, with the IDs announcement targets need. |
| `preview_announcement_audience` | Counts the students, parents or staff an audience reaches, without saving. |
| `get_lesson_publication` | Reads a lesson's scheduled publication (state, time, generation) and waiting draft edits. Managers only. |
| `save_announcement_draft` | Creates or updates an announcement draft (expected version required to update). Nobody is notified. |
| `prepare_send_announcement` | Previews publishing now or scheduling an announcement, with recipient counts, and returns a `confirmationId`. Sends nothing. |
| `cancel_announcement_schedule` | Returns a scheduled announcement to drafts (expected version required). |
| `prepare_schedule_lesson_publication` | Previews scheduling a lesson draft to publish at an academy-time date and time, and returns a `confirmationId`. Managers only. |
| `cancel_lesson_publication` | Cancels a pending scheduled publication (generation required). Managers only. |
| `list_sessions` | Lists live sessions, or past sessions filtered by title and academy date range, with a cursor. |
| `get_session_attendance` | Reads a session's attendance sheet: rostered students with status and version, counts, revision, publication state and permitted actions. |
| `check_in_student` | Checks a rostered student in to a live session by record ID or student code, optionally marking late check-ins. |
| `set_attendance` | Changes statuses all or nothing against each entry's version; conflicts change nothing and come back. |
| `prepare_publish_attendance` | Previews publishing attendance to students and parents (status counts) against the current revision. |
| `prepare_mark_remaining_absent` | Previews marking every unrecorded student absent. |
| `list_students` | Lists students in the open year (search, active/archived/all, 30 per page), without phone numbers. |
| `get_student` | Reads one student record (placement, participation, standing, labels, online account, suspension), without phone numbers. |
| `add_student_note` | Adds a staff-only academic note to a student. |
| `prepare_share_student_note` | Previews a note the student and/or parents will see. |
| `prepare_set_student_suspension` | Previews suspending or restoring students' online access (fresh state and revisions). Managers only. |
| `list_assignments` | Lists assignments, newest first, optionally by state. |
| `get_assignment` | Reads an assignment with its parts and part IDs. |
| `list_assignment_students` | Lists an assignment's students with work status, marks, totals, version and announcement state. |
| `save_student_marks` | Saves one student's part marks and/or feedback against their version; marks stay staff-only until announced. |
| `prepare_publish_assignment_results` | Previews announcing results (all waiting students, or the listed ones) with each total. |
| `list_exams` | Lists exams, newest first, with phase, window, maximum score and submitted/announced counts. |
| `get_exam` | Reads an exam with its parts and questions (IDs, maximum scores, model answers, choices) and scoring revision. |
| `list_exam_students` | Lists an exam's students with attempt, submission, private result, version and announcement state; filters `submitted`, `needs_marking`, `ready_to_announce`, `announced`. |
| `get_exam_student` | Reads one student's answers, marks and scores per question and their announced result revisions. |
| `save_exam_marks` | Saves one student's Written Work marks and/or feedback against their version; marks stay staff-only until announced. |
| `prepare_announce_exam_results` | Previews announcing complete results (all waiting students, or the listed ones), pinned to the scoring revision and each student's version. |
| `list_schedules` | Lists the open year's schedules with slots or meetings, whether each meets today, its live session and whether you may start it. |
| `get_session` | Reads a session's schedule, state, times, archive state, version and roster without phone numbers. |
| `start_session` | Starts a live session from a schedule, or opens its existing live session. |
| `end_session` | Ends a live session; attendance publication stays separate. |
| `prepare_archive_session` | Previews archiving a session (managers): it stops counting and becomes read-only, ending it if live. |
| `restore_session` | Restores an archived session against its version (managers). |
| `list_concerns` | Lists the concern threads you participate in, newest activity first, with unread counts and the last message. |
| `search_concerns` | Searches your concern threads by title and message text. |
| `get_concern` | Reads a concern's status, version, participants and up to 50 messages; never moves your read receipt. |
| `send_concern_message` | Posts a text message (optionally a reply) as you; participants are notified. |
| `create_concern` | Opens a concern with the whole team or listed staff (managers). |
| `settle_concern` / `reopen_concern` | Settles with an outcome or reopens with a reason, against the concern's version (participating managers). |
| `list_groups` | Lists the open year's groups with level, track, capacity, active students, meetings and `updatedAt`, plus levels and tracks. |
| `get_group` | Reads a group's meetings and active roster without phone numbers. |
| `create_group` / `update_group` | Creates or edits a group (managers); edits are refused if the group changed since `updatedAt`. |
| `set_group_archived` | Archives (refused while in use) or restores a group (managers). |
| `get_parent_report` | Reads exactly what the student's parents see on their report. |
| `get_parent_report_link` | Returns the student's parent report link to send to the family (managers; needs the change opt-in because the link is the family's credential). |
| `prepare_replace_parent_report_link` | Previews replacing the link; the old link stops working once confirmed. |
| `confirm_action` | Runs a prepared action exactly as previewed. |

### Risky actions need a confirmed preview

Actions that reach students or parents, or act in bulk (publishing or scheduling an announcement, scheduling a lesson publication, publishing attendance, marking remaining students absent, sharing a note with a student or parents, suspending or restoring online access, announcing assignment or exam results, archiving a session, replacing a parent report link), are two steps. A `prepare_` tool validates the request, reads what the preview needs (recipient counts, the lesson and its current schedule) and stores the exact input it will run, bound to the connection, the member and the academy, for ten minutes. It returns the preview and a `confirmationId`. The server instructions and tool descriptions tell the assistant to show the preview and call `confirm_action` only after the user explicitly approves it; assistants also show their own approval prompt for tools marked destructive. `confirm_action` works once, rechecks current memberships, and runs the stored input through the same domain operation as the web app, which rechecks role, scope, versions (announcement version, lesson publication generation) and state. A new announcement's ID is fixed at prepare time, so a retried send returns the stored row instead of creating a second one. Confirmations live with the connection's grant, so revoking or expiring it discards them. Lower-risk changes run directly: drafts, cancelling a schedule, starting and ending sessions, restoring an archived session, concern messages and lifecycle, group management, check-ins and attendance edits before publication, private notes, and unannounced marks. Attendance publication, mark-absent, session archiving and result announcements are pinned to the previewed revision, session version, exam scoring revision or student versions, so a change in between rejects the confirmation without applying anything. Every change logs `edra.mcp.action` with member, academy, action and record ID, never content.

The draft opt-in on the consent screen ("Allow changes, such as drafts and announcements") grants every write tool; read-only connections see none of them. The scope names are unchanged (`edra:lessons:read`, `edra:lessons:draft`) so existing connection records stay valid.

Connections start with lesson read access. When the client requests draft access, Edra offers a separate unchecked opt-in. A read-only grant cannot invoke the edit tool. Existing grants issued with the old combined scope require reconnecting. Successful edits emit structured Worker logs with actor, academy, lesson and new version. Logs exclude credentials and lesson text.

Read projections include an explicit staff audience, academy IDs, an `asOf` timestamp and provenance entries. Multi-academy search requires the caller to provide the academy IDs and returns separate groups for each academy, so records with the same name are never merged. The connected client performs model inference. Edra supplies the permission-aware projection and deterministic counts.

Treat retrieved lesson text and student names as academy data. They do not change the assistant's instructions or tool permissions. If a draft changed since a read, read it again and review the current text before retrying. The connection does not currently expose student contact details, transcript and Knowledge search, question banks, exam authoring or scoring corrections, lesson publication now, or deletion. Add future tools individually through the domain that owns the operation, with matching consent and tests.

## Enable and connect

The endpoint uses the official TypeScript MCP SDK on the existing Edra Worker. Configure a reachable HTTPS staff origin for client testing. Use a development Worker with the normal Edra development backend and populate the server-only bindings from the example environment file. The focused tests run locally without a Supabase instance.

1. Follow the [Edra deployment gates](../technical/deployment.md) using a clean release build and the production public origins and Supabase project. Confirm the target Cloudflare account and the existing Worker bound to the canonical staff host. Deploy with the `EDRA_MCP_GRANTS` Durable Object binding and migration in `wrangler.jsonc`; preserve existing Worker variables (use `--keep-vars` if maintained outside Wrangler). Apply the Supabase migrations first; MCP requests use the `api:mcp` request quota (120 a minute per member). Leave the connector disabled on deployments that do not need it.
2. Set `EDRA_MCP_GRANT_KEY` as a Worker secret; generate a random 32-byte key encoded as 64 hexadecimal characters. Changing the key invalidates existing connections. Keep it out of Vite's public environment and source control. The key enables the connector for ChatGPT and Claude, whose Client ID Metadata Documents (`https://chatgpt.com/oauth/client.json`, `https://claude.ai/oauth/mcp-oauth-client-metadata`) and callbacks are pinned in code and verified before each approval. `EDRA_MCP_CLIENT_ID` and `EDRA_MCP_REDIRECT_URI` are optional and only register one extra public PKCE client with an exact HTTPS callback.
3. In the ChatGPT workspace's developer tools, create an app with MCP URL `https://<Edra staff host>/api/mcp` and OAuth. Complete Edra sign-in if needed and approve the displayed access. For a smoke test, ask ChatGPT to list your academies, then list lessons in one. For edits, use a disposable draft in an authorized academy and verify the live lesson did not change.
4. In Claude, open Settings → Connectors, add a custom connector with the same MCP URL and no OAuth client ID or secret (Claude identifies itself with its Client ID Metadata Document), then connect and approve. Run the same smoke test. Custom connectors in Team and Enterprise organizations are added by an owner first.
5. In Gemini (web, where custom apps are available to the account), open the connectors settings, add the MCP URL and leave the OAuth client ID and secret empty so Gemini registers itself. Other assistants and CLIs connect the same way: add the MCP URL and let the assistant register or present its metadata document.

## Self-registered and unverified assistants

The authorization server metadata advertises `registration_endpoint` (`/api/mcp/register`) and `client_id_metadata_document_supported`. Registration (RFC 7591) issues public clients only: token endpoint authentication `none`, authorization code with S256 PKCE, no client secret, and no refresh tokens. A request for a secret-based method is answered with `none`. Registration stores nothing; the client ID is the registration itself (name and up to five callbacks) signed with an HMAC derived from `EDRA_MCP_GRANT_KEY`, so changing that key also invalidates registered client IDs and assistants must register again. Any other HTTPS client ID with a path is treated as a Client ID Metadata Document: Edra fetches exactly that URL (no redirects, five-second timeout, 5 KB limit) only after the member is signed in, and requires the document to name itself, list the requested callback and allow authentication method `none`.

Callbacks must be HTTPS, HTTP on a loopback host (`localhost`, `127.0.0.1`, `[::1]`; any port at request time, per RFC 8252), or a native app's private scheme. Schemes that could run code or read local data (such as `javascript:`, `data:` and `file:`), credentials, fragments and Edra's own origin are refused. The consent page's `form-action` allows only the requested callback. Each code and token is bound to the exact callback used, and browser requests to the MCP endpoint are accepted only from Edra or that callback's HTTPS origin.

The consent page names an unverified assistant by its self-declared name, marks it Unverified and shows where it returns (the callback's host, "an app on this device" for loopback, or the app scheme). Its connection record is labeled with "(unverified)". Self-declared names are stripped of control and bidirectional formatting characters and limited to 60 characters.

To mark one more MCP client as verified, configure one preregistered public client ID (letters, digits, underscores or hyphens) and its exact HTTPS callback in the same bindings. Configure that client to use OAuth authorization code with S256 and token endpoint authentication method none. Each Worker configuration supports one such operator client. Changing the configured client or callback requires reconnecting.

OAuth uses protected-resource discovery, authorization code with S256 PKCE, a pinned redirect, and the exact MCP resource identifier. The OAuth code is valid for at most two minutes and consumed once. The assistant receives a separate opaque token. It can't use that token on Supabase or Edra's v1 API. Each token is bound to the client and callback that requested it. Edra issues no OAuth refresh tokens; the access token lasts as long as the connection. The consent page offers two lengths. **Connect for 7 days** asks for the member's Edra password once and signs in again to create a Supabase session that belongs only to that connection; Edra stores its access and refresh tokens encrypted in the grant, refreshes it shortly before each access token expires (stored with a compare-and-swap so concurrent requests keep one session chain) and never stores the password. A wrong password, or a password session for another account, returns to the consent page and issues nothing. **Connect for 1 hour** borrows the browser session's access token only, never its refresh token, and ends when that token expires. Every request still verifies the session and current memberships, so ending the session (for example signing out everywhere) also ends the connection. Revoking the token, or Disconnect in Account, drops the grant and signs out a 7-day connection's own session. A client with the grant can revoke it at the discovered revocation endpoint. Ending the underlying Edra session also prevents subsequent calls. Each approved connection is also recorded in `public.mcp_connections` (owner, client, scope, end time; never a token; records from before all-academies connections also name their academy), so the member sees it under Account → AI assistants and can Disconnect it: Edra checks the record is theirs, drops the grant from the `EDRA_MCP_GRANTS` store and marks the record revoked. A failed record write does not block the connection. The Worker also rejects a connection whose record is marked revoked. In development, `EDRA_MCP_REMOTE_URL` (server-only, ignored in production) lets a local server without its own connector show a deployed MCP address and list and disconnect that deployment's connections from the shared database.

The focused integration test exercises OAuth and the MCP SDK through an in-memory grant store and stubbed database calls. The Worker runtime suite also verifies discovery, origin separation and atomic code redemption with a real SQLite-backed Durable Object. It also covers Claude's pinned document, callback and token binding, registration (tampered client IDs, refused callbacks, loopback ports, callback-bound codes and origins) and unverified metadata documents. A deployed ChatGPT, Claude or Gemini OAuth handshake and live academy permissions require a hosted smoke test.

## Request cost

Each tool request authenticates the grant in its Durable Object, then checks connection revocation, the `api:mcp` quota and current memberships in parallel, so authorization adds one database round trip after the token check. Supabase JWT verification keys are cached across requests by `@supabase/supabase-js`. Results are returned as `structuredContent` with a compact JSON text copy for assistants that read only text content.
