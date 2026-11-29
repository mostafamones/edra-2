import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const origin = "http://127.0.0.1:6274";
const staff = new URL(process.argv[2] ?? "http://app.lvh.me:3001");
if (staff.protocol !== "http:" || staff.hostname !== "app.lvh.me" || !staff.port || staff.origin !== staff.href.slice(0, -1)) {
  throw new Error("Use the loopback Edra staff origin, for example http://app.lvh.me:3001");
}
const resource = new URL("/api/mcp", staff);
const clientId = "edra-local-inspector";
const callback = origin + "/oauth/callback";
const flows = new Map();
const accounts = new Map();
const credential = () => randomBytes(32).toString("base64url");

const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Edra MCP Inspector</title>
<style>
body{font:16px system-ui;max-width:56rem;margin:3rem auto;padding:0 1rem;color:#162530;background:#f8fafc}
h1{margin:0 0 1rem}button,select,textarea{font:inherit}button,select{padding:.4rem .7rem}textarea{width:100%;min-height:6rem}
form,section{margin:1.2rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:1rem;background:#e9eef2}
label{display:block;margin:.6rem 0 .2rem}button[disabled]{opacity:.5}#notice{min-height:1.3em}
</style>
<main><h1>Edra MCP Inspector</h1>
<p id="notice" role="status"></p>
<section><a href="/connect">Connect your Edra account</a> <button id="revoke" type="button" disabled>Revoke connection</button></section>
<form id="call"><label for="tool">Tool</label><select id="tool" required></select>
<label for="args">Arguments (JSON)</label><textarea id="args" required spellcheck="false">{}</textarea>
<button id="run" disabled>Run tool</button></form>
<details><summary>Selected tool schema</summary><pre id="schema"></pre></details>
<h2>Result</h2><pre id="result" aria-live="polite"></pre></main><script src="/inspector.js"></script></html>`;

const js = `
const byId = id => document.getElementById(id);
const notice = byId("notice"), tool = byId("tool"), run = byId("run"), revoke = byId("revoke");
let tools = [];
async function api(path, input) {
  const res = await fetch(path, input === undefined ? {} : {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(input)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message);
  return data;
}
function describe() {
  const selected = tools.find(item => item.name === tool.value);
  byId("schema").textContent = selected ? JSON.stringify(selected.inputSchema, null, 2) : "";
  return selected;
}
async function load() {
  try {
    const result = await api("/tools");
    tools = result.tools;
    notice.textContent = result.connected ? tools.length + " tools available" : "Connect to discover your tools.";
    tool.replaceChildren(...tools.map(item => new Option(item.title ?? item.name, item.name)));
    run.disabled = !tools.length;
    revoke.disabled = !result.connected;
    describe();
  } catch (error) {
    notice.textContent = error.message;
  }
}
tool.onchange = () => { byId("args").value = "{}"; describe(); };
byId("call").onsubmit = async event => {
  event.preventDefault();
  let args;
  try { args = JSON.parse(byId("args").value); }
  catch { byId("result").textContent = "Enter valid JSON."; return; }
  const selected = describe();
  if (selected?.annotations?.readOnlyHint === false && !confirm("Run this action in your connected academy?")) return;
  run.disabled = true;
  try { byId("result").textContent = JSON.stringify(await api("/call", { name:tool.value, arguments:args }), null, 2); }
  catch (error) { byId("result").textContent = error.message; }
  finally { run.disabled = !tools.length; }
};
revoke.onclick = async () => {
  try { await api("/revoke", {}); byId("result").textContent = "Connection revoked."; await load(); }
  catch (error) { notice.textContent = error.message; }
};
load();`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url, origin);
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'" };
  function send(status, type, body, more = {}) {
    res.writeHead(status, { ...headers, ...more, "Content-Type": type });
    res.end(body);
  }
  const json = (status, body) => send(status, "application/json", JSON.stringify(body));
  if (req.headers.host !== "127.0.0.1:6274" || url.origin !== origin || (req.method !== "GET" && req.headers.origin !== origin)) {
    return json(403, { message: "This inspector accepts only local browser requests." });
  }

  const now = Date.now();
  for (const [state, flow] of flows) if (flow.expires <= now) flows.delete(state);
  for (const [id, account] of accounts) if (account.expires <= now) accounts.delete(id);
  const id = /(?:^|;\s*)edra_inspector=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie ?? "")?.[1];
  const redirect = (where, cookie) => send(303, "text/plain", "", { Location: where, ...(cookie ? { "Set-Cookie": cookie } : {}) });
  const oauth = (name, data) => fetch(new URL(resource.href + "/" + name), { method: "POST", body: new URLSearchParams(data), signal: AbortSignal.timeout(10000) });

  try {
    if (req.method === "GET" && url.pathname === "/") return send(200, "text/html; charset=utf-8", page);
    if (req.method === "GET" && url.pathname === "/inspector.js") return send(200, "text/javascript; charset=utf-8", js);
    if (req.method === "GET" && url.pathname === "/connect") {
      const discovery = await fetch(new URL("/.well-known/oauth-authorization-server", staff), { signal: AbortSignal.timeout(10000) });
      if (!discovery.ok) return json(503, { message: "Edra MCP OAuth discovery is unavailable." });
      const metadata = await discovery.json();
      const authorize = new URL(metadata.authorization_endpoint);
      if (authorize.origin !== staff.origin || !metadata.code_challenge_methods_supported?.includes("S256")) {
        return json(503, { message: "Edra OAuth metadata did not match the local test instance." });
      }
      if (flows.size >= 10) return json(429, { message: "Too many pending connections. Wait for one to expire." });
      const browser = id ?? credential(), state = credential(), verifier = credential();
      flows.set(state, { browser, verifier, expires: now + 5 * 60_000 });
      authorize.search = new URLSearchParams({
        client_id: clientId, redirect_uri: callback, response_type: "code", state, resource: resource.href,
        scope: metadata.scopes_supported.join(" "), code_challenge_method: "S256",
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      });
      return redirect(authorize.href, "edra_inspector=" + browser + "; HttpOnly; SameSite=Lax; Path=/");
    }
    if (req.method === "GET" && url.pathname === "/oauth/callback") {
      const state = url.searchParams.get("state"), flow = flows.get(state);
      if (!flow || flow.browser !== id || url.searchParams.get("iss") !== staff.origin) {
        return json(400, { message: "This connection link is invalid or expired. Reconnect from the inspector." });
      }
      flows.delete(state);
      if (url.searchParams.has("error")) return redirect("/");
      const code = url.searchParams.get("code");
      if (!code) return json(400, { message: "Edra did not return an authorization code." });
      const response = await oauth("token", { client_id: clientId, redirect_uri: callback, code,
        code_verifier: flow.verifier, grant_type: "authorization_code", resource: resource.href });
      if (!response.ok) return json(401, { message: "Edra could not exchange the code. Reconnect from the inspector." });
      const token = await response.json();
      accounts.set(id, { token: token.access_token, expires: now + token.expires_in * 1000 });
      return redirect("/");
    }

    const account = accounts.get(id);
    if (req.method === "GET" && url.pathname === "/tools" && !account) return json(200, { connected: false, tools: [] });
    if (!account) return json(401, { message: "Connect your Edra account first." });
    if (req.method === "POST" && url.pathname === "/revoke") {
      const response = await oauth("revoke", { client_id: clientId, token: account.token });
      if (!response.ok) return json(502, { message: "Edra could not revoke this connection." });
      accounts.delete(id);
      return json(200, { revoked: true });
    }
    const call = req.method === "POST" && url.pathname === "/call";
    const list = req.method === "GET" && url.pathname === "/tools";
    if (!list && !call) return json(404, { message: "Not found." });

    let body;
    if (call) {
      let text = "";
      for await (const chunk of req) {
        text += chunk;
        if (text.length > 65536) return json(413, { message: "Tool arguments are too large." });
      }
      try { body = JSON.parse(text); }
      catch { return json(400, { message: "Tool request must be valid JSON." }); }
      if (!body || typeof body.name !== "string" || !body.arguments || typeof body.arguments !== "object" || Array.isArray(body.arguments)) {
        return json(400, { message: "Include a tool name and a JSON object of arguments." });
      }
    }
    const client = new Client({ name: "Edra local MCP Inspector", version: "1" });
    const transport = new WebStandardClient(resource, account.token);
    try {
      await client.connect(transport);
      return json(200, list ? { connected: true, ...(await client.listTools()) } : await client.callTool({ name: body.name, arguments: body.arguments }));
    } catch (error) {
      if (error.code === 401) accounts.delete(id);
      return json(502, { message: "Edra could not complete this request. If the connection expired, reconnect and retry." });
    } finally {
      await client.close();
    }
  } catch {
    if (!res.headersSent) json(500, { message: "The local inspector could not complete the request." });
  }
});

class WebStandardClient extends StreamableHTTPClientTransport {
  constructor(url, token) {
    super(url, { requestInit: { headers: { Authorization: "Bearer " + token } } });
  }
}

server.listen(6274, "127.0.0.1", () => console.log("Edra MCP Inspector: " + origin));