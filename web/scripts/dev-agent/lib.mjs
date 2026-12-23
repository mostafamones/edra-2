// Pure helpers of the local agent CLI (docs/technical/dev-agent-cli.md); tested by lib.test.mjs.
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const PORTS = [3000, 3001, 3002, 3003, 3004];
export const CALLBACK_PORT = 51235;
export const EXIT = { ok: 0, refused: 1, usage: 2, auth: 3, network: 4 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ROLES = ["owner", "head_admin", "admin", "instructor"];

export class UsageError extends Error {}

/**
 * The local staff origin for an owner-supplied URL: either Edra host (app or learn) on a development port, any path.
 * Tunnels, other hosts, HTTPS deployments and production are refused here and by the server.
 */
export function localOrigin(value) {
  let url;
  try { url = new URL(value); } catch { throw new UsageError(`Not a URL: ${value}`); }
  if (url.protocol !== "http:" || !["app.edra.localhost", "learn.edra.localhost", "edra.localhost"].includes(url.hostname) || !/^300[0-4]$/.test(url.port)) {
    throw new UsageError("Only the local Edra development app is supported, for example http://app.edra.localhost:3000 (no tunnels or deployments)");
  }
  return `http://app.edra.localhost:${url.port}`;
}
export const studentOriginOf = (origin) => origin.replace("//app.", "//learn.");

export function authorizeUrl(origin, { redirectUri, state, challenge, label }) {
  const url = new URL("/auth/dev-agent", origin);
  for (const [key, value] of Object.entries({ response_type: "code", redirect_uri: redirectUri, state, code_challenge: challenge, code_challenge_method: "S256", label })) {
    url.searchParams.set(key, value);
  }
  return url.href;
}

/** The runner credential, readable only by this OS user and outside every checkout. Never printed. */
export function credentialPath(env = process.env) {
  return join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "edra", "dev-agent.json");
}
/** Local runtime state (server start lock and logs); never secret. */
export function stateDir(env = process.env) {
  return join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "edra");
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

/** `--flag value` and boolean `--flag` options after positional arguments. */
export function parseOptions(argv, { booleans = [], values = [] } = {}) {
  const positional = [], options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) { positional.push(arg); continue; }
    const name = arg.slice(2);
    if (booleans.includes(name)) { options[name] = true; continue; }
    if (!values.includes(name)) throw new UsageError(`Unknown option ${arg}`);
    const value = argv[++i];
    if (value === undefined) throw new UsageError(`${arg} needs a value`);
    if (name in options) throw new UsageError(`${arg} may be given only once`);
    options[name] = value;
  }
  return { positional, options };
}

/** Resolves a checkout's web directory for comparison (symlinks and trailing slashes do not matter). */
export function sameCheckout(a, b) {
  if (!a || !b) return false;
  const norm = (path) => { try { return realpathSync(path); } catch { return path.replace(/\/+$/, ""); } };
  return norm(a) === norm(b);
}

/**
 * Picks the server to reuse: the task checkout when it serves, otherwise any Edra server (with its limits reported),
 * otherwise none (start one).
 */
export function chooseServer(servers, taskWeb) {
  const edra = servers.filter((server) => server.edra);
  const own = edra.find((server) => sameCheckout(server.checkout, taskWeb));
  if (own) return { action: "reuse", server: own, matchesTaskCheckout: true };
  if (edra.length) {
    const server = edra.find((entry) => entry.agentApi) ?? edra[0];
    return {
      action: "reuse", server, matchesTaskCheckout: false,
      limits: `This server runs ${server.checkout ?? "an unidentified checkout"}, not the task checkout ${taskWeb}. It can reproduce existing behavior but cannot prove edits made only in the task checkout${server.agentApi ? "" : ", and it has no local agent API (open sessions there need its own code)"}.`,
    };
  }
  return { action: "start" };
}

/**
 * A persona reference: a logical ID (account:staff:…, account:student:…), a role (owner, head_admin, admin,
 * instructor; instructor:2 picks the second instructor), student or student:N (most active first), shared or
 * shared:N (multi-academy synthetic students, most active first), or a student record UUID.
 */
export function resolvePersona(personas, reference) {
  if (/^account:(staff|student):[a-z0-9-]+$/.test(reference)) {
    const all = [...personas.staff, ...personas.students];
    return all.find((entry) => entry.logicalId === reference) ?? null;
  }
  if (UUID.test(reference)) return personas.students.find((entry) => entry.recordId === reference) ?? null;
  const match = /^([a-z_]+)(?::([1-9][0-9]*))?$/.exec(reference);
  if (!match) return null;
  const index = Number(match[2] ?? 1) - 1;
  if (match[1] === "student") return personas.students[index] ?? null;
  if (match[1] === "shared") return personas.students.filter((entry) => entry.shared)[index] ?? null;
  if (!ROLES.includes(match[1])) return null;
  return personas.staff.filter((entry) => entry.role === match[1])[index] ?? null;
}

/** Persona listing filters for large academies. */
export function filterPersonas(personas, { role, search, limit }) {
  const text = search?.toLowerCase();
  const keep = (entry) => !text || entry.displayName.toLowerCase().includes(text) || entry.logicalId.includes(text)
    || entry.recordId === search || Boolean(entry.academies?.some((slug) => slug.toLowerCase().includes(text)));
  const max = limit === undefined ? 20 : Number(limit);
  if (!Number.isInteger(max) || max < 1 || max > 500) throw new UsageError("--limit must be 1–500");
  const staff = role && role !== "student" ? personas.staff.filter((entry) => entry.role === role) : role === "student" ? [] : personas.staff;
  const students = role && role !== "student" ? [] : personas.students.filter(keep);
  return { ...personas, staff: staff.filter(keep), students: students.slice(0, max), studentsTotal: students.length };
}

export const isUuid = (value) => UUID.test(value);
