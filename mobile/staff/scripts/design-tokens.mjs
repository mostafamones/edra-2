// Writes src/design/tokens.generated.ts from the web theme (development time only).
//   node scripts/design-tokens.mjs          write
//   node scripts/design-tokens.mjs --check  exit 1 when the generated file is out of date
import { readFileSync, writeFileSync } from "node:fs";
import { generate } from "../src/design/tokens.build.ts";

const source = new URL("../../../web/src/styles/globals.css", import.meta.url);
const target = new URL("../src/design/tokens.generated.ts", import.meta.url);
const next = generate(readFileSync(source, "utf8"));
if (process.argv.includes("--check")) {
  let current = "";
  try { current = readFileSync(target, "utf8"); } catch {}
  if (current !== next) { console.error("tokens.generated.ts is out of date: run npm run tokens"); process.exit(1); }
  console.log("Design tokens match web/src/styles/globals.css");
} else {
  writeFileSync(target, next);
  console.log("Wrote src/design/tokens.generated.ts");
}
