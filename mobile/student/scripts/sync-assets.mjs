// Renders bundled Hugeicons 1.5 SVGs
// and approved Edra artwork SVGs into high-DPI PNGs using the pinned @resvg/resvg-js dependency.
// Run from mobile/student: npm run sync:assets
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const STROKE = "1.5";

function renderPng(svgText, width) {
  return new Resvg(svgText, { fitTo: { mode: "width", value: width } }).render().asPng();
}

// 1. Hugeicons 1.5 -> 96x96 template PNGs
const iconsSourceDir = join(root, "assets/hugeicons");
const iconsOutDir = join(root, "src/design/icons/generated");
mkdirSync(iconsOutDir, { recursive: true });

const iconFiles = readdirSync(iconsSourceDir)
  .filter((name) => name.endsWith(".svg"))
  .sort();

for (const file of iconFiles) {
  const slug = file.replace(/\.svg$/, "");
  const svg = readFileSync(join(iconsSourceDir, file), "utf8");
  const widths = [...svg.matchAll(/stroke-width="([^"]+)"/g)];
  if (!widths.length || widths.some(([, width]) => width !== STROKE)) {
    throw new Error(`Hugeicon ${file} must use stroke width ${STROKE}`);
  }
  writeFileSync(join(iconsOutDir, `${slug}.png`), renderPng(svg, 96));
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

// 3. Product illustrations -> transparent PNGs at 3x their view box width
const illustrationSourceDir = join(root, "assets/illustrations");
const illustrationOutDir = join(root, "src/design/illustrations/generated");
mkdirSync(illustrationOutDir, { recursive: true });
const illustrationFiles = walkSvgs(illustrationSourceDir);
for (const file of illustrationFiles) {
  const svg = readFileSync(file, "utf8");
  const viewBoxWidth = Number(svg.match(/viewBox="[\d.]+ [\d.]+ ([\d.]+)/)?.[1]);
  if (!viewBoxWidth) throw new Error(`Illustration ${file} needs a view box`);
  const name = relative(illustrationSourceDir, file).replace(/\.svg$/, "").replaceAll("/", "--");
  writeFileSync(join(illustrationOutDir, `${name}.png`), renderPng(svg, viewBoxWidth * 3));
}

console.log(
  `Synced ${iconFiles.length} Hugeicons, ${artworkFiles.length} approved artworks and ${illustrationFiles.length} illustrations.`,
);
