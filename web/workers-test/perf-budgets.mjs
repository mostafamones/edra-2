import { readdir, readFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const root = process.cwd();
const clientDir = resolve(root, "dist/client");
const serverDir = resolve(root, "dist/server");

const ROUTE_GZ_BUDGET_KB = {
  "__root__": 350,
  "/": 430,
  "/pricing": 380,
  "/auth/login": 380,
  "/app/$academySlug": 520,
  "/app/$academySlug/students/": 660,
  "/app/$academySlug/assessments/": 580,
  "/learn": 500,
};

const ROUTE_MAX_FILES = {
  "__root__": 12,
  "/": 45,
  "/pricing": 40,
  "/auth/login": 35,
  "/app/$academySlug": 110,
  "/app/$academySlug/students/": 170,
  "/app/$academySlug/assessments/": 155,
  "/learn": 100,
};

const WORKER_TOTAL_GZ_BUDGET_MIB = 5.5;
const WORKER_STATIC_INIT_GZ_BUDGET_MIB = 0.5;
const FORBIDDEN_SERVER_MODULES = [
  /tesseract-core-lstm/i,
  /(?:^|\/)heic-to-/i,
  /pdf\.worker/i,
  /(?:^|\/)hls-/i,
  /(?:^|\/)excel-/i,
  /(?:^|\/)openjpeg-/i,
];

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const sizeCache = new Map();
async function fileSizes(filePath) {
  if (sizeCache.has(filePath)) return sizeCache.get(filePath);
  const buf = await readFile(filePath);
  const res = { raw: buf.byteLength, gz: gzipSync(buf, { level: 9 }).byteLength };
  sizeCache.set(filePath, res);
  return res;
}

const importRe = /(?:^|[\n;])\s*import\s*(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/gm;
const exportFromRe = /(?:^|[\n;])\s*export\s+[\s\S]*?\s+from\s+["']([^"']+)["']/gm;

function staticImports(src) {
  const specs = new Set();
  for (const re of [importRe, exportFromRe]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src))) specs.add(m[1]);
  }
  return [...specs];
}

async function traceStaticClosure(baseDir, entryAbs, cache) {
  if (cache.has(entryAbs)) return cache.get(entryAbs);
  const visited = new Set();
  const queue = [entryAbs];
  while (queue.length) {
    const cur = queue.shift();
    if (visited.has(cur)) continue;
    visited.add(cur);
    if (!/\.(m?js)$/.test(cur)) continue;
    let src;
    try { src = await readFile(cur, "utf8"); } catch { continue; }
    for (const spec of staticImports(src)) {
      if (!spec.startsWith(".")) continue;
      const target = resolve(dirname(cur), spec);
      if (!visited.has(target)) queue.push(target);
    }
  }
  cache.set(entryAbs, visited);
  return visited;
}

const failures = [];

// 1. Check static asset cache headers
const headersFile = await readFile(resolve(root, "public/_headers"), "utf8").catch(() => "");
if (!headersFile.includes("/_build/assets/*") || !headersFile.includes("immutable")) {
  failures.push("public/_headers must configure immutable Cache-Control for /_build/assets/*");
}

// 2. Check client route JS gzipped budgets
const serverFiles = await walk(serverDir);
const manifestFile = serverFiles.find((f) => f.includes("_tanstack-start-manifest"));
if (!manifestFile) throw new Error("Missing _tanstack-start-manifest in dist/server; run `npm run build` first.");
const { tsrStartManifest } = await import(pathToFileURL(manifestFile).href);
const manifest = tsrStartManifest();

const clientCache = new Map();
console.log("Client route JS budgets (gzipped):");
for (const [routeId, budgetKB] of Object.entries(ROUTE_GZ_BUDGET_KB)) {
  const route = manifest.routes[routeId];
  if (!route) {
    failures.push(`Expected route ${routeId} in TanStack Start manifest`);
    continue;
  }
  const sources = routeId === "__root__" ? [manifest.routes.__root__] : [manifest.routes.__root__, route];
  if (routeId.startsWith("/app/$academySlug/") && manifest.routes["/app/$academySlug"]) {
    sources.splice(1, 0, manifest.routes["/app/$academySlug"]);
  }
  if (routeId.startsWith("/learn/") && manifest.routes["/learn"]) {
    sources.splice(1, 0, manifest.routes["/learn"]);
  }
  const files = new Set();
  for (const r of sources) {
    for (const p of r.preloads ?? []) {
      const abs = join(clientDir, p.replace(/^\//, ""));
      for (const f of await traceStaticClosure(clientDir, abs, clientCache)) files.add(f);
    }
  }
  let gz = 0;
  let raw = 0;
  for (const f of files) {
    const s = await fileSizes(f);
    raw += s.raw;
    gz += s.gz;
  }
  const gzKB = +(gz / 1024).toFixed(1);
  const rawKB = +(raw / 1024).toFixed(1);
  const maxFiles = ROUTE_MAX_FILES[routeId];
  const sizeOk = gzKB <= budgetKB;
  const filesOk = maxFiles === undefined || files.size <= maxFiles;
  const status = sizeOk && filesOk ? "OK" : "FAIL";
  console.log(`  [${status}] ${routeId}: ${gzKB} KB gz (${rawKB} KB raw, ${files.size}/${maxFiles ?? "∞"} files) / budget ${budgetKB} KB gz`);
  if (!sizeOk) failures.push(`Route ${routeId} JS ${gzKB} KB gz exceeds budget ${budgetKB} KB gz`);
  if (!filesOk) failures.push(`Route ${routeId} preloads ${files.size} files exceeding budget ${maxFiles}`);
}

// 3. Check Cloudflare Worker server module budget and forbidden browser-only assets
const serverCache = new Map();
const staticServer = await traceStaticClosure(serverDir, join(serverDir, "index.js"), serverCache);
let totalGz = 0;
let staticGz = 0;
for (const f of serverFiles) {
  const ext = extname(f);
  if (ext !== ".js" && ext !== ".mjs" && ext !== ".wasm") continue;
  const rel = relative(serverDir, f).replaceAll("\\", "/");
  for (const pattern of FORBIDDEN_SERVER_MODULES) {
    if (pattern.test(rel)) failures.push(`Browser-only asset leaked into Worker bundle: ${rel}`);
  }
  const s = await fileSizes(f);
  totalGz += s.gz;
  if (staticServer.has(f)) staticGz += s.gz;
}
const totalMiB = +(totalGz / 1024 / 1024).toFixed(2);
const staticMiB = +(staticGz / 1024 / 1024).toFixed(2);
console.log("\nCloudflare Worker bundle budgets (gzipped):");
console.log(`  [${totalMiB <= WORKER_TOTAL_GZ_BUDGET_MIB ? "OK" : "FAIL"}] Total packaged ES+WASM: ${totalMiB} MiB gz / budget ${WORKER_TOTAL_GZ_BUDGET_MIB} MiB gz`);
console.log(`  [${staticMiB <= WORKER_STATIC_INIT_GZ_BUDGET_MIB ? "OK" : "FAIL"}] Static cold-start graph: ${staticMiB} MiB gz / budget ${WORKER_STATIC_INIT_GZ_BUDGET_MIB} MiB gz`);
if (totalMiB > WORKER_TOTAL_GZ_BUDGET_MIB) failures.push(`Worker total ${totalMiB} MiB gz exceeds budget ${WORKER_TOTAL_GZ_BUDGET_MIB} MiB gz`);
if (staticMiB > WORKER_STATIC_INIT_GZ_BUDGET_MIB) failures.push(`Worker static init ${staticMiB} MiB gz exceeds budget ${WORKER_STATIC_INIT_GZ_BUDGET_MIB} MiB gz`);

if (failures.length) {
  console.error("\nPerformance budget failures:");
  for (const failure of failures) console.error("  - " + failure);
  process.exit(1);
}
console.log("\nAll performance budgets passed.");
