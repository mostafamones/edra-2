import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from "vite";
import { access, readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { validDevelopmentTunnelHost } from "./src/lib/routing/development.ts";

const HUGEICONS_PKG = "@hugeicons/core-free-icons";
const HUGEICONS_VIRTUAL_ID = "\0edra-dev-hugeicons";
const HUGEICONS_IMPORT_RE = /(?:import|export)\s*\{([^}]+)\}\s*from\s*["']@hugeicons\/core-free-icons["']/g;
const HUGEICONS_EXPORT_LINE_RE = /^export\s*\{([^}]+)\}\s*from\s*['"]\.\/([^'"]+)['"];?$/gm;

function extractHugeiconNames(code: string, target: Set<string>): boolean {
  let added = false;
  for (const match of code.matchAll(HUGEICONS_IMPORT_RE)) {
    for (const part of match[1].split(",")) {
      const cleaned = part.trim().replace(/^type\s+/, "");
      const name = cleaned.split(/\s+as\s+/)[0]?.trim();
      if (name && !target.has(name)) {
        target.add(name);
        added = true;
      }
    }
  }
  return added;
}

/**
 * Dev-only optimization: `@hugeicons/core-free-icons` re-exports 6,000+ icons from its barrel,
 * which Vite otherwise pre-bundles into a 7.4 MB file (+ 9.3 MB map = ~20 MB over the wire) and
 * stalls SSR workerd startup for ~4 seconds. In dev, emit a virtual module containing only the
 * icons imported in `src/`, invalidating automatically if HMR introduces a new icon.
 */
function devHugeiconsBarrelPlugin(): Plugin {
  let server: ViteDevServer | null = null;
  let rootDir = process.cwd();
  let exportToFile: Map<string, string> | null = null;
  let usedIcons: Set<string> | null = null;
  const fileCache = new Map<string, { ident: string; body: string }>();

  async function ensureIndex(): Promise<Map<string, string>> {
    if (exportToFile) return exportToFile;
    const indexPath = join(rootDir, "node_modules", HUGEICONS_PKG, "dist/esm/index.js");
    const indexCode = await readFile(indexPath, "utf8");
    const map = new Map<string, string>();
    for (const match of indexCode.matchAll(HUGEICONS_EXPORT_LINE_RE)) {
      const file = match[2];
      for (const spec of match[1].split(",")) {
        const alias = spec.trim().split(/\s+as\s+/)[1]?.trim();
        if (alias) map.set(alias, file);
      }
    }
    exportToFile = map;
    return map;
  }

  async function scanSrc(dir: string, target: Set<string>): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    await Promise.all(entries.map(async (entry) => {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) return scanSrc(full, target);
      if (!/\.[cm]?[jt]sx?$/.test(entry.name)) return;
      const code = await readFile(full, "utf8");
      if (code.includes(HUGEICONS_PKG)) extractHugeiconNames(code, target);
    }));
  }

  async function ensureUsedIcons(): Promise<Set<string>> {
    if (usedIcons) return usedIcons;
    const found = new Set<string>();
    await scanSrc(join(rootDir, "src"), found);
    usedIcons = found;
    return found;
  }

  async function readIconFile(file: string): Promise<{ ident: string; body: string }> {
    const cached = fileCache.get(file);
    if (cached) return cached;
    const raw = await readFile(join(rootDir, "node_modules", HUGEICONS_PKG, "dist/esm", file), "utf8");
    const exportMatch = raw.match(/export\s*\{\s*([A-Za-z0-9_$]+)\s+as\s+default\s*\};?/);
    if (!exportMatch) throw new Error(`Unexpected Hugeicons module format in ${file}`);
    const body = raw
      .replace(/export\s*\{\s*[A-Za-z0-9_$]+\s+as\s+default\s*\};?\s*/g, "")
      .replace(/\/\/# sourceMappingURL=.*$/gm, "")
      .trim();
    const entry = { ident: exportMatch[1], body };
    fileCache.set(file, entry);
    return entry;
  }

  return {
    name: "edra-dev-hugeicons-barrel",
    apply: "serve",
    enforce: "pre",
    config() {
      return {
        optimizeDeps: { exclude: [HUGEICONS_PKG] },
        environments: { ssr: { optimizeDeps: { exclude: [HUGEICONS_PKG] } } },
      };
    },
    configResolved(config) {
      rootDir = config.root;
    },
    configureServer(devServer) {
      server = devServer;
    },
    resolveId(source) {
      if (source === HUGEICONS_PKG) return HUGEICONS_VIRTUAL_ID;
    },
    async load(id) {
      if (id !== HUGEICONS_VIRTUAL_ID) return;
      const [index, icons] = await Promise.all([ensureIndex(), ensureUsedIcons()]);
      const byFile = new Map<string, string[]>();
      for (const name of icons) {
        const file = index.get(name);
        if (!file) continue;
        const list = byFile.get(file);
        if (list) list.push(name);
        else byFile.set(file, [name]);
      }
      const chunks: string[] = [];
      const exports: string[] = [];
      await Promise.all([...byFile.entries()].map(async ([file, names]) => {
        const { ident, body } = await readIconFile(file);
        chunks.push(body);
        for (const name of names) {
          exports.push(name === ident ? ident : `${ident} as ${name}`);
        }
      }));
      return {
        code: `${chunks.join("\n")}\nexport { ${exports.join(", ")} };\n`,
        map: { mappings: "" },
      };
    },
    transform(code, id) {
      if (!usedIcons || id === HUGEICONS_VIRTUAL_ID || !code.includes(HUGEICONS_PKG)) return;
      if (extractHugeiconNames(code, usedIcons) && server) {
        for (const env of Object.values(server.environments)) {
          const mod = env.moduleGraph.getModuleById(HUGEICONS_VIRTUAL_ID);
          if (mod) env.moduleGraph.invalidateModule(mod);
        }
      }
    },
  };
}

/**
 * Dev-only optimization: Vite's dev server inlines base64 source maps into third-party
 * `node_modules` JS responses (often 2.5x larger on the wire, plus CPU cost to synthesize
 * fallback maps). Skipping source maps for `node_modules` keeps full source maps for all `src/`
 * files while cutting dev transfer volume and parse time dramatically, especially over remote
 * connections.
 */
function devSkipNodeModulesSourcemapsPlugin(): Plugin {
  return {
    name: "edra-dev-skip-node-modules-sourcemaps",
    apply: "serve",
    enforce: "post",
    applyToEnvironment: (env) => env.name === "client",
    transform(code, id) {
      const cleanId = id.split("?", 1)[0];
      if (!cleanId.includes("/node_modules/") || !/\.[cm]?js$/.test(cleanId)) return;
      return { code, map: { mappings: "" } };
    },
  };
}

/**
 * Dev-only optimization: Vite dev does not tree-shake barrel files (`src/modules/<domain>/index.ts`,
 * `shell.ts`, `sidebar.ts`, etc.), so importing one hook or helper from a cross-linked domain barrel
 * forces the browser and SSR isolate to load hundreds of unrelated modules on every page refresh.
 * For pure re-export barrels under `src/modules/`, rewrite named imports directly to their defining
 * leaf module (like Next.js `optimizePackageImports`), invalidating cached barrel maps on HMR edits.
 */
function devOptimizeBarrelsPlugin(): Plugin {
  let modulesRoot = "";
  type BarrelEntry = { file: string; imported: string };
  const barrelCache = new Map<string, Map<string, BarrelEntry> | null>();
  const NAMED_IMPORT_RE = /(^|[\n;])([ \t]*)import\s*\{([^}]+)\}\s*from\s*(["'])([^"']+)\4\s*;?/g;
  const PURE_REEXPORT_STMT_RE = /^export\s+(type\s+)?\{([^}]+)\}\s+from\s+["'](\.[^"']+)["']$/;

  async function resolveLocalFile(fromFile: string, specifier: string): Promise<string | null> {
    const base = resolve(dirname(fromFile), specifier);
    const candidates = /\.[cm]?[jt]sx?$/.test(base)
      ? [base]
      : [`${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")];
    for (const candidate of candidates) {
      try { await access(candidate); return candidate; } catch { /* Try next candidate. */ }
    }
    return null;
  }

  async function getBarrelMap(filePath: string, visiting = new Set<string>()): Promise<Map<string, BarrelEntry> | null> {
    const clean = filePath.split("?", 1)[0];
    if (!clean.startsWith(modulesRoot) || !/\.[cm]?tsx?$/.test(clean) || /\.(?:test|server)\.[^.]+$/.test(clean)) return null;
    if (barrelCache.has(clean)) return barrelCache.get(clean)!;
    if (visiting.has(clean)) return null;
    visiting.add(clean);
    let raw: string;
    try { raw = await readFile(clean, "utf8"); } catch { barrelCache.set(clean, null); return null; }
    const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").trim();
    if (!stripped) { barrelCache.set(clean, null); return null; }
    const stmts = stripped.split(";").map((s) => s.trim()).filter(Boolean);
    if (!stmts.length) { barrelCache.set(clean, null); return null; }
    const direct: Array<{ target: string; exported: string; imported: string }> = [];
    for (const stmt of stmts) {
      const m = stmt.match(PURE_REEXPORT_STMT_RE);
      if (!m) { barrelCache.set(clean, null); return null; }
      if (m[1]) continue; // Pure `export type { ... }` has no runtime exports.
      const target = await resolveLocalFile(clean, m[3]);
      if (!target) { barrelCache.set(clean, null); return null; }
      for (const part of m[2].split(",")) {
        const trimmed = part.trim();
        if (!trimmed || trimmed.startsWith("type ")) continue;
        const asMatch = trimmed.match(/^([A-Za-z0-9_$]+)\s+as\s+([A-Za-z0-9_$]+)$/);
        if (asMatch) direct.push({ target, imported: asMatch[1], exported: asMatch[2] });
        else if (/^[A-Za-z0-9_$]+$/.test(trimmed)) direct.push({ target, imported: trimmed, exported: trimmed });
        else { barrelCache.set(clean, null); return null; }
      }
    }
    const map = new Map<string, BarrelEntry>();
    for (const item of direct) {
      const nested = await getBarrelMap(item.target, visiting);
      const leaf = nested?.get(item.imported);
      map.set(item.exported, leaf ?? { file: item.target, imported: item.imported });
    }
    barrelCache.set(clean, map);
    return map;
  }

  return {
    name: "edra-dev-optimize-barrels",
    apply: "serve",
    configResolved(config) {
      modulesRoot = join(config.root, "src/modules/");
    },
    configureServer(server) {
      const invalidate = (file: string) => {
        if (file.startsWith(modulesRoot)) barrelCache.clear();
      };
      server.watcher.on("change", invalidate);
      server.watcher.on("add", invalidate);
      server.watcher.on("unlink", invalidate);
    },
    async transform(code, id) {
      const cleanId = id.split("?", 1)[0];
      if (!cleanId.includes("/src/") || cleanId.includes("/node_modules/") || id.startsWith("\0")) return;
      if (!code.includes("import") || (!code.includes("/modules/") && !code.includes("./") && !code.includes("../"))) return;
      const matches = [...code.matchAll(NAMED_IMPORT_RE)];
      if (!matches.length) return;
      let changed = false;
      let out = "";
      let lastIndex = 0;
      for (const match of matches) {
        const [full, prefix, indent, specList, , specifier] = match;
        const start = match.index!;
        let replacement: string | null = null;
        if (specifier.startsWith("@/modules/") || specifier.startsWith("./") || specifier.startsWith("../") || specifier.startsWith("/src/modules/")) {
          const resolved = await this.resolve(specifier, cleanId, { skipSelf: true });
          const targetId = resolved?.id;
          if (targetId && !targetId.includes("?") && targetId.startsWith(modulesRoot)) {
            const barrelMap = await getBarrelMap(targetId);
            if (barrelMap && barrelMap.size > 0) {
              const grouped = new Map<string, string[]>();
              const fallback: string[] = [];
              for (const rawSpec of specList.split(",")) {
                const trimmed = rawSpec.trim();
                if (!trimmed || trimmed.startsWith("type ")) continue;
                const asMatch = trimmed.match(/^([A-Za-z0-9_$]+)\s+as\s+([A-Za-z0-9_$]+)$/);
                const importedName = asMatch ? asMatch[1] : trimmed;
                const localName = asMatch ? asMatch[2] : trimmed;
                const entry = barrelMap.get(importedName);
                if (entry) {
                  const spec = entry.imported === localName ? localName : `${entry.imported} as ${localName}`;
                  const list = grouped.get(entry.file);
                  if (list) list.push(spec);
                  else grouped.set(entry.file, [spec]);
                } else {
                  fallback.push(trimmed);
                }
              }
              if (grouped.size > 0) {
                const lines: string[] = [];
                for (const [leafFile, specs] of grouped) {
                  lines.push(`${indent}import { ${specs.join(", ")} } from ${JSON.stringify(leafFile)};`);
                }
                if (fallback.length) {
                  lines.push(`${indent}import { ${fallback.join(", ")} } from ${JSON.stringify(specifier)};`);
                }
                replacement = `${prefix}${lines.join("\n")}`;
              }
            }
          }
        }
        out += code.slice(lastIndex, start) + (replacement ?? full);
        if (replacement !== null) changed = true;
        lastIndex = start + full.length;
      }
      if (!changed) return;
      out += code.slice(lastIndex);
      return { code: out, map: null };
    },
  };
}

/**
 * Dev-only optimization: prime the Cloudflare SSR workerd isolate as soon as Vite starts
 * listening so the first browser request does not wait on cold SSR module loading.
 */
function devWarmSsrPlugin(): Plugin {
  return {
    name: "edra-dev-warm-ssr",
    apply: "serve",
    configureServer(server) {
      if (process.env.CI === "true" || process.env.VITEST) return;
      server.httpServer?.once("listening", () => {
        const address = server.httpServer?.address();
        const port = typeof address === "object" && address ? address.port : server.config.server.port;
        if (!port) return;
        const timer = setTimeout(() => {
          void fetch(`http://127.0.0.1:${port}/`, {
            headers: { host: `edra.localhost:${port}` },
          }).catch(() => {});
        }, 150);
        timer.unref();
      });
    },
  };
}

const publicKeys = [
  "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "EDRA_COOKIE_DOMAIN",
  "EDRA_MARKETING_ORIGIN", "EDRA_APP_ORIGIN", "EDRA_LEARN_ORIGIN",
] as const;

export default defineConfig(async ({ mode, command }) => {
  const [{ cloudflare }, { tanstackStart }, { default: react }] = await Promise.all([
    import("@cloudflare/vite-plugin"), import("@tanstack/react-start/plugin/vite"), import("@vitejs/plugin-react"),
  ]);
  const env = loadEnv(mode, process.cwd(), ["VITE_", "NEXT_PUBLIC_", "EDRA_DEV_TUNNEL_HOST"]);
  const tunnel = mode === "production" ? null : validDevelopmentTunnelHost(process.env.EDRA_DEV_TUNNEL_HOST ?? env.EDRA_DEV_TUNNEL_HOST);
  let devPort = 3000;
  if (command === "serve" && mode === "development") {
    const args = process.argv;
    const index = args.indexOf("--port");
    const explicit = args.find(arg => arg.startsWith("--port="))?.slice(7) ?? (index >= 0 ? args[index + 1] : undefined);
    for (const candidate of explicit ? [Number(explicit)] : [3000, 3001, 3002, 3003, 3004]) {
      const available = await new Promise<boolean>((resolve, reject) => {
        const probe = createServer();
        probe.once("error", (error: NodeJS.ErrnoException) => error.code === "EADDRINUSE" ? resolve(false) : reject(error));
        probe.listen(candidate, "127.0.0.1", () => probe.close(() => resolve(true)));
      });
      if (available) { devPort = candidate; break; }
      if (candidate === 3004 || explicit) throw new Error("Development port unavailable (3000–3004).");
    }
    for (const key of ["EDRA_MARKETING_ORIGIN", "EDRA_APP_ORIGIN", "EDRA_LEARN_ORIGIN"]) {
      const host = key === "EDRA_APP_ORIGIN" ? "app.edra.localhost" : key === "EDRA_LEARN_ORIGIN" ? "learn.edra.localhost" : "edra.localhost";
      const url = new URL(env[`VITE_${key}`] || `http://${host}:3000`);
      if (url.protocol === "http:" && ["edra.localhost", "app.edra.localhost", "learn.edra.localhost"].includes(url.hostname)) {
        url.port = String(devPort);
        env[`VITE_${key}`] = url.origin;
      }
    }
  }
  const define = Object.fromEntries(publicKeys.map((key) => [
    `import.meta.env.VITE_${key}`,
    JSON.stringify(env[`VITE_${key}`] ?? env[`NEXT_PUBLIC_${key}`] ?? ""),
  ]));
  if (command === "serve" && mode === "development") {
    for (const key of ["EDRA_MARKETING_ORIGIN", "EDRA_APP_ORIGIN", "EDRA_LEARN_ORIGIN"]) {
      define[`process.env.${key}`] = JSON.stringify(env[`VITE_${key}`]);
    }
  }
  return {
    define,
    // Academy slugs may be "assets". Keep framework assets in an invalid slug namespace.
    build: { assetsDir: "_build/assets" },
    resolve: { tsconfigPaths: true },
    server: { host: "127.0.0.1", port: devPort, strictPort: true, allowedHosts: ["edra.localhost", "app.edra.localhost", "learn.edra.localhost", ...(tunnel ? [tunnel.split(":")[0]] : [])] },
    plugins: [
      devHugeiconsBarrelPlugin(),
      devSkipNodeModulesSourcemapsPlugin(),
      devWarmSsrPlugin(),
      cloudflare({ viteEnvironment: { name: "ssr" } }),
      tanstackStart({ srcDirectory: "src", router: { routeFileIgnorePattern: "\\.test\\.[^.]+$" }, importProtection: { behavior: "error" } }),
      react(),
      devOptimizeBarrelsPlugin(),
      {
        name: "include-tesseract-worker-map",
        enforce: "post",
        apply: "build",
        async generateBundle(_options, bundle) {
          if (this.environment.name !== "ssr") return;
          for (const fileName of Object.keys(bundle)) {
            if (!/(?:^|\/)worker\.min-[\w-]+\.js$/.test(fileName)) continue;
            // Vite copies this third-party URL asset without its referenced source map.
            // Wrangler validates that reference when packaging server modules.
            const source = await readFile(join(process.cwd(), "node_modules/tesseract.js/dist/worker.min.js.map"));
            this.emitFile({ type: "asset", fileName: fileName.replace(/worker\.min-[\w-]+\.js$/, "worker.min.js.map"), source });
          }
        },
      } satisfies Plugin,
      {
        name: "exclude-local-secret-artifacts",
        enforce: "post",
        apply: "build",
        generateBundle(_options, bundle) {
          for (const name of Object.keys(bundle)) {
            if (/^(?:\.dev\.vars|\.env)/.test(name.split("/").pop()!)) delete bundle[name];
          }
        },
        async closeBundle() {
          if (this.environment.name !== "ssr") return;
          // Includes files copied from public/ and stale files, without reading their contents.
          let found = false;
          async function clean(dir: string): Promise<void> {
            let entries;
            try { entries = await readdir(dir, { withFileTypes: true }); }
            catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
            for (const entry of entries) {
              const path = join(dir, entry.name);
              if (/^(?:\.dev\.vars|\.env)/.test(entry.name)) { await rm(path, { recursive: true, force: true }); found = true; }
              else if (entry.isDirectory()) await clean(path);
            }
          }
          await clean("dist");
          if (found) throw new Error("Secret-named build artifact removed; inspect public assets and rebuild");
        },
      } satisfies Plugin,
    ],
  };
});
