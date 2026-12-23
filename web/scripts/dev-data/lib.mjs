// Pure helpers of the developer data CLI (docs/technical/dev-data-cli.md); tested by lib.test.mjs.
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export const DEFAULT_ORIGIN = "http://app.edra.localhost:3000";
export const EXIT = { ok: 0, refused: 1, usage: 2, auth: 3, network: 4 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class UsageError extends Error {}

/** Only the local development staff origin; the server refuses every other host. */
export function checkOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== "http:" || url.hostname !== "app.edra.localhost" || !/^300[0-4]$/.test(url.port) || url.pathname !== "/" || url.search || url.hash) {
    throw new UsageError("--origin must be the local staff app, for example http://app.edra.localhost:3000");
  }
  return url.origin;
}

/** An academy selector: its slug (or an academy or run UUID). The server resolves it among the grant's academies only. */
export function checkAcademy(value) {
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(value)) throw new UsageError("--academy must be an academy slug from: npm run dev:data -- academies");
  return value;
}

export function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url"), state: randomBytes(24).toString("base64url") };
}

export function authorizeUrl(origin, { redirectUri, state, challenge }) {
  const url = new URL("/auth/dev-cli", origin);
  for (const [key, value] of Object.entries({ response_type: "code", redirect_uri: redirectUri, state, code_challenge: challenge, code_challenge_method: "S256" })) {
    url.searchParams.set(key, value);
  }
  return url.href;
}

/** The single credential file, readable only by the user. Never printed, never passed as an argument or variable. */
export function credentialPath(env = process.env) {
  return join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "edra", "dev-data-cli.json");
}
export function saveCredential(path, credential) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify(credential), { mode: 0o600 });
  chmodSync(path, 0o600);
}
export function loadCredential(path) {
  if (!existsSync(path)) return null;
  try {
    const value = JSON.parse(readFileSync(path, "utf8"));
    return typeof value.token === "string" && typeof value.origin === "string" ? value : null;
  } catch { return null; }
}
export function removeCredential(path) { rmSync(path, { force: true }); }

/** `--flag value` and boolean `--flag` options after positional arguments; repeated `--param k=v` collect. */
export function parseOptions(argv, { booleans = [], values = [], repeated = [] } = {}) {
  const positional = [], options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) { positional.push(arg); continue; }
    const name = arg.slice(2);
    if (booleans.includes(name)) { options[name] = true; continue; }
    if (!values.includes(name) && !repeated.includes(name)) throw new UsageError(`Unknown option ${arg}`);
    const value = argv[++i];
    if (value === undefined) throw new UsageError(`${arg} needs a value`);
    if (repeated.includes(name)) (options[name] ??= []).push(value);
    else if (name in options) throw new UsageError(`${arg} may be given only once`);
    else options[name] = value;
  }
  return { positional, options };
}

/** `--param name=value` pairs; values that parse as JSON (numbers, booleans, arrays) are typed. */
export function parseParams(pairs = []) {
  const params = {};
  for (const pair of pairs) {
    const at = pair.indexOf("=");
    if (at < 1) throw new UsageError(`--param expects name=value, got "${pair}"`);
    const raw = pair.slice(at + 1);
    let value = raw;
    try { value = JSON.parse(raw); } catch { /* plain string */ }
    params[pair.slice(0, at)] = value;
  }
  return params;
}

/** A stable UUID for one labelled write of one script invocation, so retrying the invocation replays its writes. */
export function derivedKey(invocation, label) {
  const hex = createHash("sha256").update(`${invocation}:${label}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
export const isUuid = (value) => typeof value === "string" && UUID.test(value);

/** A script by name from the scripts folder, or a .mjs path inside this checkout's web/ folder. */
export function resolveScript(nameOrPath, { scriptsDir, webDir, cwd = process.cwd() }) {
  if (/^[a-z0-9][a-z0-9-]*$/.test(nameOrPath)) {
    const file = join(scriptsDir, `${nameOrPath}.mjs`);
    if (!existsSync(file)) throw new UsageError(`No script named ${nameOrPath}; run "scripts" to list them`);
    return file;
  }
  const file = resolve(cwd, nameOrPath);
  const inside = relative(webDir, file);
  if (!file.endsWith(".mjs") || !inside || inside.startsWith("..") || isAbsolute(inside) || inside.split(sep).includes("node_modules") || !existsSync(file)) {
    throw new UsageError("A script path must be an existing .mjs file inside this checkout's web/ folder");
  }
  return file;
}

/** Checks script parameters against the script's declared params: unknown names refused, required ones present. */
export function checkParams(declared = {}, params) {
  for (const name of Object.keys(params)) if (!Object.hasOwn(declared, name)) throw new UsageError(`Unknown script parameter "${name}"`);
  for (const [name, spec] of Object.entries(declared)) {
    if (params[name] === undefined && spec.default !== undefined) params[name] = spec.default;
    if (spec.required && params[name] === undefined) throw new UsageError(`Missing script parameter "${name}"`);
    if (spec.choices && params[name] !== undefined && !spec.choices.includes(params[name])) {
      throw new UsageError(`Script parameter "${name}" must be one of ${spec.choices.join(", ")}`);
    }
  }
  return params;
}

/** The preview counterpart of a write operation, when the catalogue has one. */
export function previewOf(name, catalogue) {
  const base = name.replace(/\.(create|set|apply|link)$/, "");
  const candidate = `${base}.preview`;
  return base !== name && catalogue.some((entry) => entry.name === candidate) ? candidate : null;
}

/** Read-only existing tooling a script may invoke. Full create/refresh/reset keep their own commands and approvals. */
export const TOOLS = { "dev-academy": { file: "scripts/dev-academy/cli.mjs", actions: ["dry-run", "inspect", "verify"] } };
export function toolCommand(name, args, webDir) {
  const tool = Object.hasOwn(TOOLS, name) ? TOOLS[name] : null;
  if (!tool) throw new UsageError(`Unknown tool ${name}`);
  if (!tool.actions.includes(args[0])) throw new UsageError(`${name} ${args[0] ?? ""} is not available to scripts; allowed: ${tool.actions.join(", ")}`);
  if (args.some((arg) => typeof arg !== "string")) throw new UsageError("Tool arguments must be strings");
  return [process.execPath, [join(webDir, tool.file), ...args]];
}
