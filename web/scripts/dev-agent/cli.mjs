#!/usr/bin/env node
// Local agent CLI: find the running local Edra app, authorize a trusted runner once, and open independent generated
// staff/student sessions of registered ready synthetic academies in a dedicated agent browser.
// Guide: docs/technical/dev-agent-cli.md. Output is JSON on stdout; progress messages go to stderr.
// Exit codes: 0 ok, 1 refused by Edra, 2 usage, 3 authorization needed, 4 Edra unreachable.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes, createHash, randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  CALLBACK_PORT, EXIT, PORTS, UsageError, authorizeUrl, chooseServer, credentialPath, filterPersonas, isUuid, loadCredential, localOrigin,
  parseOptions, removeCredential, resolvePersona, sameCheckout, saveCredential, stateDir, studentOriginOf,
} from "./lib.mjs";
import { callbackCopy, callbackPage } from "../callback-page.mjs";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "../..");
const CALLBACK_HOST = "127.0.0.1";
const USAGE = `Usage: npm run dev:agent -- <command>
  discover [--origin URL]                    find running Edra dev servers, their checkouts and which to reuse
  server [--own-checkout]                    reuse a running Edra server, or start npm run dev here when none runs
  authorize [--origin URL] [--label TEXT] [--no-open]
                                             one-time browser consent by the allowlisted developer (callback ${CALLBACK_HOST}:${CALLBACK_PORT})
  status                                     runner, project and expiry
  academies                                  registered ready synthetic academies (older recipes included)
  personas --academy SLUG|RUN [--role ROLE] [--search TEXT] [--limit N]
                                             generated staff and linked students of one academy
  open --academy SLUG|RUN --persona REF [--path /…] [--minutes N] [--launch] [--profile NAME]
                                             new independent session; prints a single-use handoffUrl for a dedicated browser
                                             REF: owner | head_admin | admin | instructor[:N] | student[:N] | logical ID | student record UUID
  sessions                                   this runner's sessions of the last day
  end SESSION_ID                             end one session now
  revoke                                     revoke the runner, end all its sessions and delete the local credential
Common: --origin http://app.edra.localhost:300x selects the local server (default: the authorized one).`;

class Refused extends Error {
  constructor(body, status) { super(body?.error ?? "refused"); this.body = body; this.status = status; }
}
class Unreachable extends Error {}

const print = (value) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
const note = (...parts) => process.stderr.write(`${parts.join(" ")}\n`);

/** One HTTP exchange with a local server; "localhost" resolves the loopback family Vite listens on; Host names the app. */
function send(origin, path, { method = "GET", token, body, timeout = 120_000 } = {}) {
  const url = new URL(origin);
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolveResponse, reject) => {
    const req = httpRequest({
      host: "localhost", port: url.port, path, method, timeout,
      headers: { Host: url.host, Accept: "application/json, text/html", ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { if (text.length < 400_000) text += chunk; });
      res.on("end", () => {
        let json = null;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolveResponse({ status: res.statusCode, json, text });
      });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (error) => reject(new Unreachable(`Edra is not reachable at ${origin} (${error.code ?? error.message}).`)));
    if (payload) req.write(payload);
    req.end();
  });
}

// ---------------------------------------------------------------------------------------------
// Discovery and startup

/** The working directory of the process listening on a loopback port (Linux /proc or lsof); null when unknown. */
function listenerCheckout(port) {
  let pid = null;
  try {
    const out = execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    pid = Number(out.trim().split("\n")[0]) || null;
  } catch {
    try {
      const out = execFileSync("ss", ["-ltnpH", `sport = :${port}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      pid = Number(/pid=(\d+)/.exec(out)?.[1]) || null;
    } catch { /* unavailable */ }
  }
  if (!pid) return { pid: null, checkout: null };
  try { return { pid, checkout: readlinkSync(`/proc/${pid}/cwd`) }; } catch { /* not Linux */ }
  try {
    const out = execFileSync("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return { pid, checkout: /^n(.+)$/m.exec(out)?.[1] ?? null };
  } catch { return { pid, checkout: null }; }
}

/** What answers on one port: an Edra server (with or without the agent API) and its checkout. */
async function probe(origin) {
  const port = Number(new URL(origin).port);
  const health = await send(origin, "/api/development/agent/health", { timeout: 60_000 }).catch(() => null);
  if (!health) return { port, origin, responding: false, edra: false };
  if (health.status === 200 && health.json?.data?.service === "edra-web") {
    const { checkout, pid } = listenerCheckout(port);
    return { port, origin, studentOrigin: health.json.data.studentOrigin, responding: true, edra: true, agentApi: true, checkout, pid };
  }
  const login = await send(origin, "/auth/login", { timeout: 60_000 }).catch(() => null);
  const edra = login?.status === 200 && /<title>[^<]*Edra<\/title>/.test(login.text);
  const listener = edra ? listenerCheckout(port) : { pid: null, checkout: null };
  return { port, origin, studentOrigin: edra ? studentOriginOf(origin) : undefined, responding: true, edra, agentApi: false, checkout: listener.checkout, pid: listener.pid };
}

async function discover(options) {
  const origins = options.origin ? [localOrigin(options.origin)] : PORTS.map((port) => `http://app.edra.localhost:${port}`);
  const servers = (await Promise.all(origins.map(probe))).filter((server) => server.responding);
  const choice = chooseServer(servers, WEB);
  return {
    ok: true, taskCheckout: WEB, servers: servers.map((server) => ({ ...server, matchesTaskCheckout: sameCheckout(server.checkout, WEB) })),
    recommendation: choice.action === "reuse"
      ? { action: "reuse", origin: choice.server.origin, studentOrigin: choice.server.studentOrigin, matchesTaskCheckout: choice.matchesTaskCheckout, ...(choice.limits ? { limits: choice.limits } : {}) }
      : { action: "start", command: "npm run dev:agent -- server" },
  };
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Waits for a server from this checkout to answer its health check (first requests compile; allow minutes). */
async function waitForOwn(deadline) {
  while (Date.now() < deadline) {
    for (const port of PORTS) {
      const server = await probe(`http://app.edra.localhost:${port}`).catch(() => null);
      if (server?.edra && sameCheckout(server.checkout, WEB)) {
        // Real readiness: the login page renders through SSR, not only the health route.
        const login = await send(server.origin, "/auth/login", { timeout: 120_000 }).catch(() => null);
        if (login?.status === 200) return server;
      }
    }
    await sleep(2000);
  }
  return null;
}

/**
 * Reuses a running Edra server. Starts `npm run dev` from this checkout only when no Edra server runs (or, with
 * --own-checkout, when none runs from this checkout). A per-user lock prevents duplicate concurrent startups.
 */
async function server(options) {
  const found = await discover({});
  const own = found.servers.find((entry) => entry.edra && entry.matchesTaskCheckout);
  if (own) return { ok: true, started: false, ...found.recommendation, server: own };
  if (found.recommendation.action === "reuse" && !options["own-checkout"]) return { ok: true, started: false, ...found.recommendation, servers: found.servers };

  const dir = stateDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = join(dir, "dev-server.lock");
  const deadline = Date.now() + 5 * 60_000;
  for (;;) {
    try {
      writeFileSync(lock, JSON.stringify({ pid: process.pid, checkout: WEB, at: new Date().toISOString() }), { flag: "wx", mode: 0o600 });
      break;
    } catch {
      const holder = (() => { try { return JSON.parse(readFileSync(lock, "utf8")); } catch { return null; } })();
      if (!holder || !alive(holder.pid) || Date.now() - Date.parse(holder.at) > 5 * 60_000) { rmSync(lock, { force: true }); continue; }
      note(`Another startup (pid ${holder.pid}, ${holder.checkout}) is in progress; waiting for it.`);
      if (Date.now() > deadline) throw new Refused({ ok: false, error: "startup_busy" }, 409);
      await sleep(3000);
      const again = await discover({});
      const ready = again.servers.find((entry) => entry.edra && (entry.matchesTaskCheckout || !options["own-checkout"]));
      if (ready) return { ok: true, started: false, server: ready, ...again.recommendation };
    }
  }
  try {
    const log = join(dir, `dev-server-${Date.now()}.log`);
    const fd = openSync(log, "a", 0o600);
    const child = spawn("npm", ["run", "dev"], { cwd: WEB, detached: true, stdio: ["ignore", fd, fd] });
    child.unref();
    closeSync(fd);
    note(`Started npm run dev (pid ${child.pid}) in ${WEB}; log ${log}. Waiting for readiness…`);
    const ready = await waitForOwn(deadline);
    if (!ready) throw new Refused({ ok: false, error: "startup_timeout", log, pid: child.pid }, 504);
    return { ok: true, started: true, pid: child.pid, log, action: "reuse", origin: ready.origin, studentOrigin: ready.studentOrigin, server: ready };
  } finally {
    rmSync(lock, { force: true });
  }
}

// ---------------------------------------------------------------------------------------------
// Runner authorization and commands

function credential() {
  const saved = loadCredential(credentialPath());
  if (!saved) throw new Refused({ ok: false, error: "unauthorized", message: "No runner credential. Ask the developer to run: npm run dev:agent -- authorize" }, 401);
  return saved;
}

async function command(name, input = {}, options = {}) {
  const chosen = options.origin ? localOrigin(options.origin) : null;
  const saved = credential();
  const origin = chosen ?? saved.origin;
  for (let attempt = 1; ; attempt++) {
    try {
      const { status, json } = await send(origin, "/api/development/agent/commands", { method: "POST", token: saved.token, body: { command: name, input } });
      if (status === 404 && !json?.error) throw new Refused({ ok: false, error: "agent_api_unavailable", message: `${origin} has no local agent API (a different checkout or Developer mode off).` }, 404);
      if (!json || json.ok !== true || status >= 400) throw new Refused(json ?? { ok: false, error: `http_${status}` }, status);
      return { origin, data: json.data };
    } catch (error) {
      // Lost responses are retried with the identical body; `open` carries its request ID, so a retry reissues.
      if (!(error instanceof Unreachable) || attempt === 3) throw error;
      note(`Retrying ${name} after a lost connection (attempt ${attempt + 1}).`);
      await sleep(1000);
    }
  }
}

function openBrowser(url) {
  const [cmd, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : spawnSync("which", ["wslview"]).status === 0 ? ["wslview", [url]] : ["xdg-open", [url]];
  try { spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch { /* the URL is printed */ }
}

/** A dedicated persistent Chromium-family profile for agent sessions, never the developer's own browser profile. */
function launchProfile(url, profile) {
  const dir = join(stateDir(), "agent-browser", profile);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const args = [`--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check", "--new-window", url];
  const candidates = process.platform === "darwin"
    ? [["open", ["-na", "Google Chrome", "--args", ...args]], ["open", ["-na", "Chromium", "--args", ...args]]]
    : ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"].map((bin) => [bin, args]);
  for (const [cmd, argv] of candidates) {
    if (process.platform !== "darwin" && spawnSync("which", [cmd]).status !== 0) continue;
    spawn(cmd, argv, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
    return { launched: cmd, profileDir: dir };
  }
  return { launched: null, profileDir: dir, message: "No Chromium-family browser found; open handoffUrl in a dedicated browser profile yourself." };
}

async function authorize(options) {
  const origin = localOrigin(options.origin ?? loadCredential(credentialPath())?.origin ?? "http://app.edra.localhost:3000");
  const label = (options.label ?? `Local agent on ${hostname()}`).slice(0, 80);
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(24).toString("base64url");
  const redirectUri = `http://${CALLBACK_HOST}:${CALLBACK_PORT}/callback`;
  const listener = createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", (error) => reject(new Error(`Cannot start the authorization callback at ${redirectUri} (${error.code ?? error.message}).`)));
    listener.listen(CALLBACK_PORT, CALLBACK_HOST, resolve);
  });
  const url = authorizeUrl(origin, { redirectUri, state, challenge, label });
  note(`The allowlisted developer opens this URL in their own browser, signs in and authorizes the runner:\n${url}`);
  if (!options["no-open"]) openBrowser(url);
  const result = await new Promise((done) => {
    const timer = setTimeout(() => done({ error: "timeout" }), 30 * 60_000);
    listener.on("request", (req, res) => {
      const callback = new URL(req.url, redirectUri);
      if (callback.pathname !== "/callback") { res.writeHead(404).end(); return; }
      const params = Object.fromEntries(callback.searchParams);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
        .end(callbackPage({ app: "Edra local agent", ...callbackCopy({ ok: Boolean(params.code) && params.state === state, error: params.error }, { done: "Runner authorized", retry: "Run <code>authorize</code> again." }) }));
      clearTimeout(timer);
      done(params);
    });
  });
  listener.close();
  if (result.state !== state || !result.code) throw new Refused({ ok: false, error: result.error ?? "access_denied", message: "Authorization was declined, expired or did not match this request." }, 401);
  const { status, json } = await send(origin, "/api/development/agent/token", { method: "POST", body: { code: result.code, code_verifier: verifier, redirect_uri: redirectUri } });
  if (status !== 200 || !json?.access_token) throw new Refused({ ok: false, error: json?.error ?? "invalid_grant" }, status);
  saveCredential(credentialPath(), { origin, token: json.access_token, expiresAt: json.expires_at, label });
  return { ok: true, authorized: true, origin, label, expiresAt: json.expires_at, credential: credentialPath() };
}

async function revoke(options) {
  const saved = loadCredential(credentialPath());
  if (!saved) return { ok: true, revoked: false, message: "No runner credential." };
  const origin = options.origin ? localOrigin(options.origin) : saved.origin;
  const { status, json } = await send(origin, "/api/development/agent/revoke", { method: "POST", token: saved.token, body: {} });
  if (status !== 200 || json?.ok !== true) {
    throw new Refused({ ok: false, error: json?.error ?? `http_${status}`, message: "Revocation was not confirmed; the credential was kept so you can retry." }, status);
  }
  removeCredential(credentialPath());
  return { ok: true, revoked: true, ...json.data };
}

async function open(options) {
  if (!options.academy || !options.persona) throw new UsageError("open needs --academy and --persona");
  const minutes = options.minutes === undefined ? undefined : Number(options.minutes);
  if (minutes !== undefined && (!Number.isInteger(minutes) || minutes < 5 || minutes > 120)) throw new UsageError("--minutes must be 5–120");
  const { data: personas } = await command("personas", { academy: options.academy }, options);
  const persona = resolvePersona(personas, options.persona);
  if (!persona) throw new Refused({ ok: false, error: "invalid_target", message: `No persona "${options.persona}" in ${personas.academy.slug}. List them with: npm run dev:agent -- personas --academy ${personas.academy.slug}` }, 404);
  const requestId = randomUUID();
  const { origin, data } = await command("open", { academy: personas.academy.runId, persona: persona.logicalId, path: options.path ?? null, requestId, ...(minutes ? { minutes } : {}) }, options);
  const result = { ok: true, origin, ...data, persona: { ...data.persona, ...(persona.recordId ? { recordId: persona.recordId } : {}) },
    note: "handoffUrl is single-use and expires in two minutes. Open it only in a dedicated agent browser profile (T3 incognito tab, Playwright context or --launch), never the developer's browser." };
  if (options.launch) result.browser = launchProfile(data.handoffUrl, options.profile ?? "default");
  return result;
}

async function main(argv) {
  const [action, ...rest] = argv;
  const { positional, options } = parseOptions(rest, {
    booleans: ["no-open", "own-checkout", "launch"], values: ["origin", "label", "academy", "persona", "path", "minutes", "role", "search", "limit", "profile"],
  });
  switch (action) {
    case "discover": return discover(options);
    case "server": return server(options);
    case "authorize": return authorize(options);
    case "status": { const { origin, data } = await command("status", {}, options); return { ok: true, origin, ...data, credential: credentialPath() }; }
    case "academies": return { ok: true, academies: (await command("academies", {}, options)).data };
    case "personas": {
      if (!options.academy) throw new UsageError("personas needs --academy");
      const { data } = await command("personas", { academy: options.academy }, options);
      return { ok: true, ...filterPersonas(data, options) };
    }
    case "open": return open(options);
    case "sessions": return { ok: true, sessions: (await command("sessions", {}, options)).data };
    case "end": if (positional.length !== 1 || !isUuid(positional[0])) throw new UsageError("end needs one session ID"); return { ok: true, ...(await command("end", { sessionId: positional[0] }, options)).data };
    case "revoke": return revoke(options);
    default: throw new UsageError(action ? `Unknown command ${action}` : "Missing command");
  }
}

if (!existsSync(join(WEB, "package.json"))) throw new Error("Run from the Edra web checkout.");
main(process.argv.slice(2)).then((result) => { print(result); process.exitCode = EXIT.ok; }, (error) => {
  if (error instanceof UsageError) { note(error.message, "\n", USAGE); process.exitCode = EXIT.usage; return; }
  if (error instanceof Unreachable) { print({ ok: false, error: "unreachable", message: `${error.message} Run: npm run dev:agent -- discover` }); process.exitCode = EXIT.network; return; }
  if (error instanceof Refused) {
    print(error.body ?? { ok: false, error: "refused" });
    process.exitCode = error.body?.error === "unauthorized" ? EXIT.auth : EXIT.refused;
    return;
  }
  print({ ok: false, error: "failed", message: error?.message ?? String(error) });
  process.exitCode = EXIT.refused;
});
