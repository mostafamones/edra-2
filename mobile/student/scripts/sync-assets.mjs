// Renders bundled Hugeicons 1.5 SVGs (regular 1.5 + bold 2.0 for iOS Bold Text)
// and approved Edra artwork SVGs into high-DPI PNGs using the pinned @resvg/resvg-js dependency.
// Run from mobile/student: npm run sync:assets
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const STROKE = "1.5";
const BOLD_STROKE = "2";

function boldSvg(svgText, filename) {
  const bold = svgText.replaceAll(`stroke-width="${STROKE}"`, `stroke-width="${BOLD_STROKE}"`);
  if (bold === svgText) {
    throw new Error(`Hugeicon ${filename} is missing stroke-width="${STROKE}"`);
  }
  return bold;
}

function renderPng(svgText, width) {
  return new Resvg(svgText, { fitTo: { mode: "width", value: width } }).render().asPng();
}

// 1. Hugeicons 1.5 -> 96x96 template PNGs (regular + bold)
const iconsSourceDir = join(root, "assets/hugeicons");
const iconsOutDir = join(root, "src/design/icons/generated");
const iconsBoldDir = join(iconsOutDir, "bold");
mkdirSync(iconsBoldDir, { recursive: true });

const iconFiles = readdirSync(iconsSourceDir)
  .filter((name) => name.endsWith(".svg"))
  .sort();

for (const file of iconFiles) {
  const slug = file.replace(/\.svg$/, "");
  const svg = readFileSync(join(iconsSourceDir, file), "utf8");
  writeFileSync(join(iconsOutDir, `${slug}.png`), renderPng(svg, 96));
  writeFileSync(join(iconsBoldDir, `${slug}.png`), renderPng(boldSvg(svg, file), 96));
}

// 2. Approved artworks -> 400x400 transparent PNGs
const artworkSourceDir = join(root, "assets/artwork");
const artworkOutDir = join(root, "src/design/artwork/generated");
mkdirSync(artworkOutDir, { recursive: true });

function walkSvgs(dir) {
  return readdirSync(dir)
    .sort()
    .flatMap((entry) => {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) return walkSvgs(full);
      return entry.endsWith(".svg") ? [full] : [];
    });
}

const artworkFiles = walkSvgs(artworkSourceDir);
for (const file of artworkFiles) {
  const rel = relative(artworkSourceDir, file).replace(/\.svg$/, "");
  const flatName = rel.replaceAll("/", "--");
  const svg = readFileSync(file, "utf8");
  writeFileSync(join(artworkOutDir, `${flatName}.png`), renderPng(svg, 400));
}

console.log(`Synced ${iconFiles.length} Hugeicons (regular + bold) and ${artworkFiles.length} approved artworks.`);
