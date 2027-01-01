import { defineConfig, loadEnv, type Plugin } from "vite";
import { readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { validDevelopmentTunnelHost } from "./src/lib/routing/development.ts";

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
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              // Consolidate core framework chunks without pulling authenticated-app modules into marketing routes.
              codeSplitting: {
                minSize: 8000,
                groups: [
                  { name: "vendor-react", test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/, priority: 30 },
                  { name: "vendor-tanstack", test: /node_modules[\\/]@tanstack[\\/]/, priority: 25 },
                  { name: "vendor-supabase", test: /node_modules[\\/]@supabase[\\/]/, priority: 20 },
                ],
              },
            },
          },
        },
      },
    },
    resolve: { tsconfigPaths: true },
    server: { host: "127.0.0.1", port: devPort, strictPort: true, allowedHosts: ["edra.localhost", "app.edra.localhost", "learn.edra.localhost", ...(tunnel ? [tunnel.split(":")[0]] : [])] },
    plugins: [
      cloudflare({ viteEnvironment: { name: "ssr" } }),
      tanstackStart({ srcDirectory: "src", router: { routeFileIgnorePattern: "\\.test\\.[^.]+$" }, importProtection: { behavior: "error" } }),
      react(),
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
