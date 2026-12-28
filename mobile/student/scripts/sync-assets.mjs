// Renders bundled Hugeicons 1.5 SVGs, approved Edra artwork SVGs and the Edra brand mark (Android
// launcher and notification icons) into high-DPI PNGs using the pinned @resvg/resvg-js dependency.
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

// 1b. Native tab bar icons -> 24pt template PNGs at @1x, @2x, @3x so UIKit sizes them by points in Debug and Release.
const barIconsOutDir = join(iconsOutDir, "bar");
mkdirSync(barIconsOutDir, { recursive: true });
for (const slug of ["home-07", "book-open-01", "file-edit", "search-01"]) {
  const svg = readFileSync(join(iconsSourceDir, `${slug}.svg`), "utf8");
  writeFileSync(join(barIconsOutDir, `${slug}.png`), renderPng(svg, 24));
  writeFileSync(join(barIconsOutDir, `${slug}@2x.png`), renderPng(svg, 48));
  writeFileSync(join(barIconsOutDir, `${slug}@3x.png`), renderPng(svg, 72));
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

// 4. Edra brand mark -> Android launcher and notification icons (assets/brand/ATTRIBUTION.md).
// Colours follow the iPhone Icon Composer file (assets/edra.icon): the mark's green (#258960, the
// .icon background) behind its soft light gradient (display-p3 stops converted to sRGB).
// The mark is placed by measuring its rendered pixels, so the adaptive layers keep every part of it
// inside Android's 66dp safe-zone circle of the 108dp canvas whatever mask a launcher applies.
const brandDir = join(root, "assets/brand");
const brandOutDir = join(brandDir, "android");
mkdirSync(brandOutDir, { recursive: true });
const markSvg = readFileSync(join(brandDir, "edra-mark.svg"), "utf8");
const brandGreen = markSvg.match(/<svg[^>]*\sfill="(#[0-9A-Fa-f]{6})"/)?.[1];
const markViewBox = markSvg.match(/<svg[^>]*\sviewBox="0 0 ([\d.]+) ([\d.]+)"/);
if (!brandGreen || !markViewBox) throw new Error("edra-mark.svg needs a root fill colour and a 0-origin view box");
const MARK_LIGHT = "#F9EEF3"; // top-left gradient stop
const MARK_SHADE = "#E1D6DB"; // bottom-right gradient stop
const markInner = markSvg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");

// Measures the mark's opaque pixels: bounding box, its centre and the farthest pixel from that centre.
function measureMark() {
  const image = new Resvg(markSvg, { fitTo: { mode: "width", value: 1000 } }).render();
  const { width, height, pixels } = image;
  const unit = Number(markViewBox[1]) / width;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  const opaque = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] < 8) continue;
      opaque.push(x, y);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  const cx = (minX + maxX + 1) / 2;
  const cy = (minY + maxY + 1) / 2;
  let radius = 0;
  for (let i = 0; i < opaque.length; i += 2) {
    const dx = Math.max(Math.abs(opaque[i] - cx), Math.abs(opaque[i] + 1 - cx));
    const dy = Math.max(Math.abs(opaque[i + 1] - cy), Math.abs(opaque[i + 1] + 1 - cy));
    radius = Math.max(radius, Math.hypot(dx, dy));
  }
  return {
    box: [minX * unit, minY * unit, (maxX + 1) * unit, (maxY + 1) * unit],
    cx: cx * unit,
    cy: cy * unit,
    radius: radius * unit,
    extent: Math.max(maxX - minX + 1, maxY - minY + 1) * unit,
  };
}

const mark = measureMark();
// `fill` is a colour, or "gradient" for the light .icon gradient across the mark's bounding box.
function placedMark({ canvas, scale, fill, background }) {
  const [x1, y1, x2, y2] = mark.box;
  const gradient = fill === "gradient"
    ? `<defs><linearGradient id="m" gradientUnits="userSpaceOnUse" x1="${x2}" y1="${y2}" x2="${x1}" y2="${y1}">` +
      `<stop offset="0" stop-color="${MARK_SHADE}"/><stop offset="1" stop-color="${MARK_LIGHT}"/></linearGradient></defs>`
    : "";
  const transform = `translate(${canvas / 2} ${canvas / 2}) scale(${scale}) translate(${-mark.cx} ${-mark.cy})`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvas} ${canvas}">`,
    gradient,
    background ? `<rect width="${canvas}" height="${canvas}" fill="${background}"/>` : "",
    `<g fill="${fill === "gradient" ? "url(#m)" : fill}" transform="${transform}">${markInner}</g>`,
    "</svg>",
  ].join("");
}

// Adaptive layers: 108dp canvas, farthest mark point 30dp from the centre (safe zone radius is 33dp).
// The background is the solid brand green (android.adaptiveIcon.backgroundColor in app.config.ts).
const adaptiveScale = 30 / mark.radius;
const BRAND_OUTPUTS = [
  ["adaptive-foreground.png", placedMark({ canvas: 108, scale: adaptiveScale, fill: "gradient" }), 1024],
  // Android 13+ themed icons use only the alpha channel; the system supplies the colours.
  ["adaptive-monochrome.png", placedMark({ canvas: 108, scale: adaptiveScale, fill: "#FFFFFF" }), 1024],
  // Legacy launchers (API 24-25) and stores: full-bleed square, proportions of the 72dp visible area.
  ["icon.png", placedMark({ canvas: 72, scale: adaptiveScale, fill: "gradient", background: brandGreen }), 1024],
  // Status-bar icon: 24dp, white on transparent, mark within the 20dp live area.
  ["notification-icon.png", placedMark({ canvas: 24, scale: 20 / mark.extent, fill: "#FFFFFF" }), 96],
];
for (const [name, svg, size] of BRAND_OUTPUTS) {
  writeFileSync(join(brandOutDir, name), renderPng(svg, size));
}

console.log(
  `Synced ${iconFiles.length} Hugeicons, ${artworkFiles.length} approved artworks, ${illustrationFiles.length} illustrations and ${BRAND_OUTPUTS.length} Android brand icons.`,
);
