#!/usr/bin/env node
// Developer data CLI: typed, scoped edits to registered synthetic academies through the running local Edra app. One
// sign-in may cover several of your academies; each request acts in one (the selected default or --academy).
// Guide: docs/technical/dev-data-cli.md. Output is JSON on stdout; progress messages go to stderr.
// Exit codes: 0 ok, 1 refused by Edra, 2 usage, 3 sign-in needed, 4 Edra unreachable.
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  DEFAULT_ORIGIN, EXIT, UsageError, authorizeUrl, checkOrigin, checkParams, credentialPath, derivedKey, isUuid, loadCredential, parseOptions,
  parseParams, pkce, previewOf, checkAcademy, removeCredential, resolveScript, saveCredential, toolCommand,
} from "./lib.mjs";
import { callbackCopy, callbackPage } from "../callback-page.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, "../..");
const SCRIPTS = join(HERE, "scripts");
const CALLBACK_HOST = "127.0.0.1";
const CALLBACK_PORT = 51234;
const USAGE = `Usage: npm run dev:data -- <command>
  login [--origin http://app.edra.localhost:3000] [--no-open]   sign in through the browser and pick one or more academies
                                                                 callback at http://${CALLBACK_HOST}:${CALLBACK_PORT}/callback
  logout                                                         revoke the grant and delete the local credential
  academies                                                      the academies the grant covers and the selected default
  use <slug>                                                     select the default academy for later commands
  status [--academy SLUG]                                        the selected academy, run, year, levels and role
  commands [--origin URL]                                       the operation catalogue (name, writes, input schema)
  call <operation> [--input JSON | --input-file FILE] [--apply] [--academy SLUG]
                                                                 run one operation; writes need --apply
  scripts                                                        list repository data scripts
  script <name|path.mjs> [--param name=value ...] [--apply] [--invocation UUID] [--academy SLUG]
                                                                 run a data script; without --apply writes are previewed`;

class Refused extends Error {
  constructor(body, status) { super(body?.error ?? "refused"); this.body = body; this.status = status; }
}
class Unreachable extends Error {}

const print = (value) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
const note = (...parts) => process.stderr.write(`${parts.join(" ")}\n`);

/** One HTTP exchange with the local app. "localhost" resolves the loopback family Vite listens on; Host names the staff app. */
function send(origin, path, { method = "GET", token, body } = {}) {
  const url = new URL(origin);
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolveResponse, reject) => {
    const req = httpRequest({
      host: "localhost", port: url.port, path, method, timeout: 120_000,
      headers: { Host: url.host, Accept: "application/json", ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { text += chunk; });
      res.on("end", () => {
        let json = null;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolveResponse({ status: res.statusCode, json });
      });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (error) => reject(new Unreachable(`Edra is not reachable at ${origin} (${error.code ?? error.message}). Start the local app with npm run dev.`)));
    if (payload) req.write(payload);
    req.end();
  });
}

function credential() {
  const saved = loadCredential(credentialPath());
  if (!saved) throw new Refused({ ok: false, error: "unauthorized", message: "Not signed in. Run: npm run dev:data -- login" }, 401);
  return saved;
}

async function api(path, options = {}) {
  // The catalogue is public on the local app; everything else presents the grant.
  const saved = options.public ? { origin: options.origin ?? loadCredential(credentialPath())?.origin ?? DEFAULT_ORIGIN } : credential();
  const { status, json } = await send(saved.origin, path, { ...options, token: options.public ? undefined : saved.token });
  if (!json || json.ok !== true || status >= 400) throw new Refused(json ?? { ok: false, error: `http_${status}` }, status);
  return json.data;
}

/** The academy a request acts in: --academy, else the saved default. The server refuses one the grant does not cover. */
let academyOverride;
const selectedAcademy = () => academyOverride ?? loadCredential(credentialPath())?.academy;

/** Retries a lost response with the identical body (same idempotency key), never a refused one. */
async function command(name, input, apply, academy = selectedAcademy()) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await api("/api/development/cli/commands", { method: "POST", body: { command: name, input, apply, ...(academy ? { academy } : {}) } });
    } catch (error) {
      if (!(error instanceof Unreachable) || attempt === 3) throw error;
      note(`Retrying ${name} after a lost connection (attempt ${attempt + 1}).`);
    }
  }
}

let catalogueCache = null;
async function catalogue(origin) {
  catalogueCache ??= await api("/api/development/cli/commands", { public: true, origin });
  return catalogueCache;
}

function openBrowser(url) {
  const [cmd, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : spawnSync("which", ["wslview"]).status === 0 ? ["wslview", [url]] : ["xdg-open", [url]];
  try { spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch { /* the URL is printed */ }
}

async function login(options) {
  const origin = checkOrigin(options.origin ?? DEFAULT_ORIGIN);
  const { verifier, challenge, state } = pkce();
  const server = createServer();
  const redirectUri = `http://${CALLBACK_HOST}:${CALLBACK_PORT}/callback`;
  await new Promise((resolve, reject) => {
    const onError = (error) => reject(new Error(`Cannot start the login callback at ${redirectUri} (${error.code ?? error.message}).`));
    server.once("error", onError);
    server.listen(CALLBACK_PORT, CALLBACK_HOST, () => {
      server.off("error", onError);
      resolve();
    });
  });
  const url = authorizeUrl(origin, { redirectUri, state, challenge });
  note(`Open this URL to sign in and choose the academy:\n${url}`);
  if (!options["no-open"]) openBrowser(url);
  const result = await new Promise((done) => {
    const timer = setTimeout(() => done({ error: "timeout" }), 5 * 60_000);
    server.on("request", (req, res) => {
      const callback = new URL(req.url, redirectUri);
      if (callback.pathname !== "/callback") { res.writeHead(404).end(); return; }
      const params = Object.fromEntries(callback.searchParams);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
        .end(callbackPage({ app: "Edra developer CLI", ...callbackCopy({ ok: Boolean(params.code) && params.state === state, error: params.error }, { done: "You're signed in", retry: "Run <code>login</code> again." }) }));
      clearTimeout(timer);
      done(params);
    });
  });
  server.close();
  if (result.state !== state || !result.code) {
    throw new Refused({ ok: false, error: result.error ?? "access_denied", message: "Sign-in was declined, expired or did not match this request." }, 401);
  }
  const { status, json } = await send(origin, "/api/development/cli/token", {
    method: "POST", body: { code: result.code, code_verifier: verifier, redirect_uri: redirectUri },
  });
  if (status !== 200 || !json?.access_token) throw new Refused({ ok: false, error: json?.error ?? "invalid_grant" }, status);
  const academies = Array.isArray(json.academies) ? json.academies : [];
  const academy = academies.find((item) => item.runId === json.run_id)?.slug ?? academies[0]?.slug;
  saveCredential(credentialPath(), { origin, token: json.access_token, runId: json.run_id, expiresAt: json.expires_at, ...(academy ? { academy } : {}) });
  return { ok: true, runId: json.run_id, expiresAt: json.expires_at, academy: academy ?? null, academies, context: await command("context", {}, false, academy) };
}

/** The academies the grant currently covers, read from the server (an academy that is no longer ready drops out). */
async function academies() {
  const saved = credential();
  const context = await command("context", {}, false, academyOverride ?? saved.academy);
  return { ok: true, selected: context.academy?.slug ?? null, data: context.academies ?? [] };
}

/** Saves the default academy after the server confirms the grant covers it. */
async function selectAcademy(slug) {
  const saved = credential();
  const context = await command("context", {}, false, slug);
  saveCredential(credentialPath(), { ...saved, academy: context.academy.slug });
  return { ok: true, selected: context.academy.slug, data: context };
}

async function logout() {
  const saved = loadCredential(credentialPath());
  if (saved) {
    await send(saved.origin, "/api/development/cli/revoke", { method: "POST", token: saved.token, body: {} }).catch(() => {});
    removeCredential(credentialPath());
  }
  return { ok: true, signedOut: true };
}

function readInput(options) {
  if (options.input && options["input-file"]) throw new UsageError("Give --input or --input-file, not both");
  const text = options["input-file"] ? readFileSync(options["input-file"], "utf8") : options.input ?? "{}";
  try { return JSON.parse(text); } catch { throw new UsageError("--input must be a JSON object"); }
}

async function call(name, options) {
  const input = readInput(options);
  const entry = (await catalogue()).find((item) => item.name === name);
  if (!entry) throw new Refused({ ok: false, error: "unsupported_command", commands: (await catalogue()).map((item) => item.name) }, 400);
  if (entry.writes && !options.apply) {
    throw new Refused({ ok: false, error: "apply_required", message: `${name} writes. Run it only when the owner asked for this change, with --apply.`, preview: previewOf(name, await catalogue()) }, 428);
  }
  // A write's idempotency key is generated once and reported, so a retry of the same change can reuse it.
  if (entry.writes && entry.input?.properties?.key && input.key === undefined) input.key = randomUUID();
  try {
    return { ok: true, command: name, ...(input.key ? { key: input.key } : {}), data: await command(name, input, Boolean(options.apply)) };
  } catch (error) {
    if (error instanceof Unreachable && input.key) error.message += ` Retry with the same key: --input '${JSON.stringify(input)}'`;
    throw error;
  }
}

function listScripts() {
  return readdirSync(SCRIPTS).filter((file) => file.endsWith(".mjs")).sort().map((file) => {
    const text = readFileSync(join(SCRIPTS, file), "utf8");
    return { name: basename(file, ".mjs"), description: /export const description = "([^"]*)"/.exec(text)?.[1] ?? "", writes: /export const writes = true/.test(text) };
  });
}

async function runScript(target, options) {
  const file = resolveScript(target, { scriptsDir: SCRIPTS, webDir: WEB });
  const module = await import(pathToFileURL(file).href);
  if (typeof module.default !== "function") throw new UsageError("A data script must export a default async function run(ctx, params)");
  const params = checkParams(module.params, parseParams(options.param));
  if (options.invocation && !isUuid(options.invocation)) throw new UsageError("--invocation must be the UUID a previous run reported");
  const invocation = options.invocation ?? randomUUID();
  const apply = Boolean(options.apply);
  if (module.writes && !apply) note("Dry run: writes are previewed or listed, not sent. Add --apply only when the owner asked for this change.");
  const entries = await catalogue();
  const calls = [];
  const ctx = {
    apply, invocation, params, web: WEB,
    context: await command("context", {}, false),
    key: (label) => derivedKey(invocation, label),
    log: (...parts) => note(`[${basename(file, ".mjs")}]`, ...parts),
    async call(name, input = {}, callOptions = {}) {
      const entry = entries.find((item) => item.name === name);
      if (!entry) throw new Refused({ ok: false, error: "unsupported_command", command: name }, 400);
      const targetAcademy = callOptions?.academy !== undefined ? checkAcademy(callOptions.academy) : selectedAcademy();
      if (entry.writes && !apply) {
        const preview = previewOf(name, entries);
        calls.push({ command: name, ...(callOptions?.academy ? { academy: targetAcademy } : {}), planned: true, preview });
        if (!preview) return { planned: true, command: name, input };
        return command(preview, Object.fromEntries(Object.entries(input).filter(([name]) => name !== "key")), false, targetAcademy);
      }
      const data = await command(name, input, entry.writes && apply, targetAcademy);
      calls.push({ command: name, ...(callOptions?.academy ? { academy: targetAcademy } : {}), writes: entry.writes, ...(entry.writes ? { replayed: Boolean(data?.replayed) } : {}) });
      return data;
    },
    tool(name, args) {
      const [cmd, argv] = toolCommand(name, args, WEB);
      const run = spawnSync(cmd, argv, { cwd: WEB, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      return { status: run.status, stdout: run.stdout, stderr: run.stderr };
    },
  };
  try {
    const result = await module.default(ctx, params);
    return { ok: true, script: basename(file, ".mjs"), invocation, apply, calls, result: result ?? null };
  } catch (error) {
    if (error instanceof Refused || error instanceof Unreachable) {
      error.extra = { script: basename(file, ".mjs"), invocation, apply, calls, retry: `Rerun with --invocation ${invocation} to replay completed writes and continue.` };
    }
    throw error;
  }
}

async function main(argv) {
  const [action, ...rest] = argv;
  const { positional, options } = parseOptions(rest, {
    booleans: ["apply", "no-open"], values: ["origin", "input", "input-file", "invocation", "academy"], repeated: ["param"],
  });
  if (options.academy !== undefined) {
    if (!["status", "call", "script", "academies"].includes(action)) throw new UsageError("--academy applies to status, call, script and academies");
    academyOverride = checkAcademy(options.academy);
  }
  switch (action) {
    case "login": return login(options);
    case "logout": return logout();
    case "academies": return academies();
    case "use": if (positional.length !== 1) throw new UsageError("use needs exactly one academy slug"); return selectAcademy(checkAcademy(positional[0]));
    case "status": return { ok: true, data: await command("context", {}, false) };
    case "commands": return { ok: true, data: await catalogue(options.origin && checkOrigin(options.origin)) };
    case "call": if (positional.length !== 1) throw new UsageError("call needs exactly one operation name"); return call(positional[0], options);
    case "scripts": return { ok: true, data: listScripts() };
    case "script": if (positional.length !== 1) throw new UsageError("script needs a name or path"); return runScript(positional[0], options);
    default: throw new UsageError(action ? `Unknown command ${action}` : "Missing command");
  }
}

main(process.argv.slice(2)).then((result) => { print(result); process.exitCode = EXIT.ok; }, (error) => {
  if (error instanceof UsageError) { note(error.message, "\n", USAGE); process.exitCode = EXIT.usage; return; }
  if (error instanceof Unreachable) { print({ ok: false, error: "unreachable", message: error.message, ...error.extra }); process.exitCode = EXIT.network; return; }
  if (error instanceof Refused) {
    const hint = ["academy_required", "academy_unavailable"].includes(error.body?.error)
      ? { message: "Choose one of the granted academies with --academy <slug> or: npm run dev:data -- use <slug>. To add academies, log in again." } : {};
    print({ ...(error.body ?? { ok: false, error: "refused" }), ...hint, ...error.extra });
    process.exitCode = error.body?.error === "unauthorized" ? EXIT.auth : EXIT.refused;
    return;
  }
  print({ ok: false, error: "failed", message: error?.message ?? String(error) });
  process.exitCode = EXIT.refused;
});
