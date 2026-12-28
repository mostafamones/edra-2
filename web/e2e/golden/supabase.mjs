// A deterministic in-memory stand-in for the Supabase Auth, PostgREST and RPC endpoints used by
// the golden-path suite. It lets `npm run test:e2e` exercise signed-in pages without Docker or a
// cloud project. Requests it does not recognize are recorded so a spec can fail loudly instead of
// silently rendering a half-mocked page.
import http from "node:http";
import { createHmac } from "node:crypto";
import { DbError, fixtures, resetFixtures, USERS } from "./fixtures.mjs";

const PORT = Number(process.env.EDRA_E2E_SUPABASE_PORT ?? 54321);
const SECRET = "edra-golden-path-secret";
const unhandled = [];
const failures = new Map();

const b64 = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
function sign(user) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64({ alg: "HS256", typ: "JWT" });
  const payload = b64({
    sub: user.id, role: "authenticated", aud: "authenticated", phone: user.phone,
    iat: now, exp: now + 3600, session_id: `session-${user.id}`, aal: "aal1",
    amr: [{ method: "password", timestamp: now }],
  });
  const signature = createHmac("sha256", SECRET).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}
function verify(token) {
  const [header, payload, signature] = token?.split(".") ?? [];
  if (!signature) return null;
  if (createHmac("sha256", SECRET).update(`${header}.${payload}`).digest("base64url") !== signature) return null;
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
  if (claims.exp * 1000 < Date.now()) return null;
  return USERS.find((user) => user.id === claims.sub) ?? null;
}
const authUser = (user) => ({
  id: user.id, aud: "authenticated", role: "authenticated", phone: user.phone, email: "",
  app_metadata: { provider: "phone", providers: ["phone"] }, user_metadata: { full_name: user.name },
  phone_confirmed_at: "2026-01-01T00:00:00Z", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  identities: [],
});
const session = (user) => ({
  access_token: sign(user), token_type: "bearer", expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: `refresh-${user.id}`, user: authUser(user),
});

// PostgREST filters on flat columns cover the queries the exercised pages issue.
function matches(row, key, expression) {
  const [operator, ...rest] = expression.split(".");
  const raw = rest.join(".");
  const value = row[key];
  switch (operator) {
    case "eq": return String(value) === raw;
    case "neq": return String(value) !== raw;
    case "is": return raw === "null" ? value == null : String(value) === raw;
    case "in": return raw.replace(/^\(|\)$/g, "").split(",").map((item) => item.replace(/^"|"$/g, "")).includes(String(value));
    case "not": return !matches(row, key, raw);
    case "ilike": {
      const pattern = new RegExp(`^${decodeURIComponent(raw).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/%/g, ".*")}$`, "i");
      return pattern.test(String(value ?? ""));
    }
    case "gte": return String(value) >= raw;
    case "lte": return String(value) <= raw;
    case "gt": return String(value) > raw;
    case "lt": return String(value) < raw;
    default: return true;
  }
}
const RESERVED = new Set(["select", "order", "limit", "offset", "or", "and", "on_conflict", "columns"]);
function query(rows, params) {
  let result = rows.filter((row) => [...params].every(([key, expression]) => {
    if (RESERVED.has(key) || key.includes(".")) return true;
    return matches(row, key, expression);
  }));
  const order = params.get("order");
  if (order) {
    const [column, direction] = order.split(",")[0].split(".");
    result = [...result].sort((a, b) => String(a[column] ?? "").localeCompare(String(b[column] ?? "")) * (direction === "desc" ? -1 : 1));
  }
  const offset = Number(params.get("offset") ?? 0);
  const limit = params.has("limit") ? Number(params.get("limit")) : undefined;
  return result.slice(offset, limit === undefined ? undefined : offset + limit);
}

function send(response, status, body, headers = {}) {
  response.writeHead(status, { "content-type": "application/json", ...headers });
  response.end(body === undefined ? "" : JSON.stringify(body));
}
async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString();
  try { return text ? JSON.parse(text) : {}; } catch { return {}; }
}
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,HEAD,OPTIONS",
  "access-control-expose-headers": "content-range, x-total-count",
};

const server = http.createServer(async (request, response) => {
  for (const [key, value] of Object.entries(cors)) response.setHeader(key, value);
  if (request.method === "OPTIONS") return send(response, 204);
  const url = new URL(request.url, `http://127.0.0.1:${PORT}`);
  const path = url.pathname;
  const bearer = request.headers.authorization?.replace(/^Bearer /, "");
  const user = verify(bearer);

  if (path === "/auth/v1/token") {
    const body = await readBody(request);
    const grant = url.searchParams.get("grant_type");
    const found = grant === "password"
      ? USERS.find((entry) => entry.phone === String(body.phone ?? "").replace(/^\+/, "") && entry.password === body.password)
      : USERS.find((entry) => `refresh-${entry.id}` === body.refresh_token);
    if (!found) return send(response, 400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
    return send(response, 200, session(found));
  }
  if (path === "/auth/v1/user") {
    if (!user) return send(response, 401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    return send(response, 200, authUser(user));
  }
  if (path === "/auth/v1/logout") return send(response, 204);
  if (path === "/auth/v1/.well-known/jwks.json") return send(response, 200, { keys: [] });

  const rest = path.match(/^\/rest\/v1\/(rpc\/)?([a-z_0-9]+)$/);
  if (rest) {
    const [, rpc, name] = rest;
    const key = `${rpc ? "rpc" : "table"}:${name}`;
    if (failures.has(key)) return send(response, failures.get(key), { code: "XX000", message: `Simulated ${name} failure`, details: null, hint: null });
    const args = rpc ? (request.method === "GET" ? Object.fromEntries(url.searchParams) : await readBody(request)) : undefined;
    const handler = fixtures[key];
    if (!handler) {
      unhandled.push(`${request.method} ${key}${url.search}`);
      // Fail closed in a recognizable way; the app's error states stay visible in traces.
      return send(response, 404, { code: "PGRST202", message: `No e2e fixture for ${key}`, details: null, hint: null });
    }
    let data;
    try { data = handler({ user, args, params: url.searchParams, method: request.method }); }
    catch (error) {
      if (error instanceof DbError) return send(response, error.status, error.body);
      unhandled.push(`${request.method} ${key}: ${error.message}`);
      return send(response, 500, { code: "XX000", message: error.message, details: null, hint: null });
    }
    if (rpc) return send(response, 200, data ?? null);
    const rows = request.method === "GET" || request.method === "HEAD" ? query(data, url.searchParams) : data;
    const single = (request.headers.accept ?? "").includes("application/vnd.pgrst.object+json");
    if (single) {
      if (rows.length === 1) return send(response, 200, rows[0]);
      return send(response, 406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows`, hint: null });
    }
    return send(response, 200, rows, { "content-range": `0-${Math.max(rows.length - 1, 0)}/${rows.length}` });
  }
  if (path.startsWith("/realtime/") || path.startsWith("/storage/") || path.startsWith("/functions/")) {
    unhandled.push(`${request.method} ${path}`);
    return send(response, 404, { message: "Not available in the e2e harness" });
  }
  unhandled.push(`${request.method} ${path}${url.search}`);
  return send(response, 404, { message: "Not found" });
});

/** Starts the stand-in on the port the e2e build points at; the spec's worker fixture owns it. */
export async function startSupabase() {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, "127.0.0.1", resolve);
  });
  return {
    /** Requests no fixture answered; specs assert this stays empty. */
    unhandled: () => [...unhandled],
    /** Makes `table:name` or `rpc:name` fail until `reset()`. */
    fail: (target, status = 500) => failures.set(target, status),
    reset: () => { unhandled.length = 0; failures.clear(); resetFixtures(); },
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
