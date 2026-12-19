import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
// Server-function and Supabase modules the previewed components import, each replaced by a synthetic fixture.
const fixtures: Record<string, string> = {
  "../src/modules/notes/actions": "./notes.tsx",
  "../src/modules/content/coupons/actions": "./coupons.ts",
  "../src/modules/content/field-actions": "./catalog.ts",
  "../src/modules/content/actions": "./content.ts",
  "../src/modules/content/curriculum-actions": "./curriculum.ts",
  "../src/modules/content/labels": "./labels.ts",
  "../src/modules/labels/queries": "./labels.ts",
  "../src/modules/concerns/actions": "./concerns.ts",
  "../src/modules/concerns/live": "./concern-live.ts",
  "../src/modules/exams/student/answering/api": "./exam-api.ts",
  "../src/modules/exams/uploads/actions": "./exam-uploads.ts",
  "../src/lib/supabase/client": "./supabase.ts",
};
const replaced = new Map(Object.entries(fixtures).map(([source, fixture]) => [file(source), file(fixture)]));
const SERVER = /from ["'](@tanstack\/react-start(\/server-only)?|node:async_hooks)["']/;
/** Like Start's client build, server-function and server-only modules become callable stubs that refuse every request. */
function serverStub(id: string) {
  const path = id.split("?")[0];
  if (!path.startsWith(file("../src/")) || !/\.tsx?$/.test(path)) return;
  const code = readFileSync(path, "utf8");
  if (!SERVER.test(code)) return;
  const names = new Set([...code.matchAll(/^export (?:async )?(?:function\*?|const|let|class) (\w+)/gm)].map(match => match[1]));
  for (const [, list] of code.matchAll(/^export \{([^}]*)\}(?! from)/gm)) for (const name of list.split(",")) if (name.trim() && !name.trim().startsWith("type ")) names.add(name.trim().split(/\s+as\s+/).pop()!);
  return `const refuse = async () => ({ ok: false, message: "Preview only. Changes are not saved." });\n${[...names].map(name => `export const ${name} = refuse;`).join("\n")}`;
}
// Isolated component review: these replacements never participate in the application build.
export default defineConfig({
  root: file("./"),
  envDir: false,
  plugins: [{ name: "synthetic-actions", enforce: "pre", resolveId(source, importer) {
    if (!importer) return;
    if (source.startsWith(".")) return replaced.get(resolve(dirname(importer), source));
    if (source.startsWith("@/")) return replaced.get(resolve(file("../src"), source.slice(2)));
    // The `@` alias has already made application imports absolute.
    return replaced.get(source);
  }, load: serverStub }],
  resolve: { alias: [
    { find: "@/components/shared/link", replacement: file("./link.tsx") },
    { find: "@/lib/navigation", replacement: file("./navigation.ts") },
    { find: "@/modules/auth", replacement: file("./auth.tsx") },
    { find: "@", replacement: file("../src") },
  ] },
  css: { postcss: file("../") },
  server: { host: "127.0.0.1", port: Number(process.env.EDRA_UI_PORT ?? 3101), strictPort: true, fs: { allow: [file("../")] } },
});
