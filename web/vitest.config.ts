import { fileURLToPath } from "node:url";

import type { Plugin } from "vite";
import { configDefaults, defineConfig } from "vitest/config";

// Workers code imports precompiled Wasm as `*.wasm?module` (a WebAssembly.Module). Node has no
// such loader, so any suite whose import graph reaches a codec would fail. Compile the real
// file instead, keeping codec behavior identical to production.
const WASM_MODULE = "\0wasm-module:";
function wasmModule(): Plugin {
  return {
    name: "edra:wasm-module",
    enforce: "pre",
    async resolveId(id, importer) {
      if (!id.endsWith(".wasm?module")) return null;
      const resolved = await this.resolve(id.slice(0, -"?module".length), importer, { skipSelf: true });
      // Encode the path so Vitest does not externalize a node_modules id it cannot load.
      return resolved ? WASM_MODULE + Buffer.from(resolved.id).toString("base64url") : null;
    },
    load(id) {
      if (!id.startsWith(WASM_MODULE)) return null;
      const file = JSON.stringify(Buffer.from(id.slice(WASM_MODULE.length), "base64url").toString());
      return `import { readFile } from "node:fs/promises";\nexport default await WebAssembly.compile(await readFile(${file}));\n`;
    },
  };
}

// Matches the "@/*" path in tsconfig.json so modules that use the alias can be tested.
export default defineConfig({
  plugins: [wasmModule()],
  test: {
    exclude: [...configDefaults.exclude, "e2e/**", "supabase/functions/**/*_test.ts", "scripts/dev-academy/**", "scripts/dev-data/**/*.test.mjs", "scripts/dev-agent/**/*.test.mjs"],
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // workerd's built-in module does not exist in Node.
      "cloudflare:workers": fileURLToPath(new URL("./src/lib/server/cloudflare-workers.stub.ts", import.meta.url)),
    },
  },
});
