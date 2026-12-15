import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { appearance } from "../appearance.ts";
import { resolveRootMode } from "../rootMode.ts";
import {
  ARTWORK_PRESET_COLORS,
  BUNDLED_ARTWORKS,
  FALLBACK_ARTWORK_ID,
  resolveArtwork,
} from "./artwork/catalog.ts";
import { artworkPalette, normalizeHex } from "./artwork/palette.ts";
import {
  DARK_COLORS,
  LIGHT_COLORS,
  colorsForScheme,
  resolveColorScheme,
} from "./tokens/colors.ts";
import { FONT_FAMILIES, HEADING_ROLES, TYPOGRAPHY } from "./tokens/typography.ts";

const studentRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");

function relativeLuminance(hex: string): number {
  const n = normalizeHex(hex);
  assert.ok(n, `Expected hex color, got ${hex}`);
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(n.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const [lighter, darker] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (lighter + 0.05) / (darker + 0.05);
}

test("semantic colors use white light canvas and true-black dark canvas", () => {
  assert.equal(LIGHT_COLORS.background, "#FFFFFF");
  assert.equal(DARK_COLORS.background, "#000000");
  assert.equal(appearance("light").background, "#FFFFFF");
  assert.equal(appearance("dark").background, "#000000");
  assert.equal(resolveColorScheme("system", "dark"), "dark");
  assert.equal(resolveColorScheme("system", null), "light");
  assert.equal(resolveColorScheme("dark", "light"), "dark");
  assert.equal(colorsForScheme("dark"), DARK_COLORS);
});

test("semantic foreground, primary, destructive and status tokens meet WCAG AA contrast", () => {
  for (const theme of [LIGHT_COLORS, DARK_COLORS]) {
    assert.ok(contrastRatio(theme.foreground, theme.background) >= 7, `${theme.scheme} fg/bg`);
    assert.ok(contrastRatio(theme.mutedForeground, theme.background) >= 4.5, `${theme.scheme} muted/bg`);
    assert.ok(contrastRatio(theme.mutedForeground, theme.surfaceMuted) >= 4.5, `${theme.scheme} muted/surfaceMuted`);
    assert.ok(contrastRatio(theme.primaryForeground, theme.primary) >= 4.5, `${theme.scheme} primary`);
    assert.ok(contrastRatio(theme.destructiveForeground, theme.destructive) >= 4.5, `${theme.scheme} destructive`);
    assert.ok(contrastRatio(theme.bannerCtaForeground, theme.bannerCtaBackground) >= 7, `${theme.scheme} banner CTA`);

    for (const [tone, set] of Object.entries(theme.status)) {
      assert.ok(
        contrastRatio(set.foreground, set.background) >= 4.5,
        `${theme.scheme} status.${tone} contrast`,
      );
    }
  }
});

test("typography maps Poppins to headings, Figtree to body, and system font to native chrome", () => {
  for (const role of HEADING_ROLES) {
    assert.ok(TYPOGRAPHY[role].fontFamily?.startsWith("Poppins_"), `${role} should use Poppins`);
  }
  for (const role of ["body", "bodyMedium", "bodyStrong", "label", "caption", "overline"] as const) {
    assert.ok(TYPOGRAPHY[role].fontFamily?.startsWith("Figtree_"), `${role} should use Figtree`);
  }
  for (const role of ["chromeTitle", "chromeAction", "chromeTab"] as const) {
    assert.equal(TYPOGRAPHY[role].fontFamily, undefined, `${role} should use system typography`);
  }

  for (const family of Object.values(FONT_FAMILIES)) {
    assert.ok(existsSync(join(studentRoot, "assets/fonts", `${family}.ttf`)), `Missing ${family}.ttf`);
  }
  assert.ok(existsSync(join(studentRoot, "assets/fonts/ATTRIBUTION.md")));
  assert.ok(existsSync(join(studentRoot, "assets/fonts/POPPINS_OFL.txt")));
  assert.ok(existsSync(join(studentRoot, "assets/fonts/FIGTREE_OFL.txt")));
});

test("artwork palette and resolver support approved repo art and built-in fallback", () => {
  assert.equal(normalizeHex("#0f0"), "#00ff00");
  assert.equal(normalizeHex("not-a-color"), null);

  const orbit = resolveArtwork("physics/orbit");
  assert.equal(orbit.id, "physics/orbit");
  assert.equal(orbit.isFallback, false);
  assert.equal(orbit.primary, "#2f9e62");
  assert.match(orbit.palette.bgFrom, /^#[0-9a-f]{6}$/);
  assert.match(orbit.palette.bgTo, /^#[0-9a-f]{6}$/);

  const recolored = resolveArtwork("physics/orbit", ARTWORK_PRESET_COLORS[1].color);
  assert.equal(recolored.primary, ARTWORK_PRESET_COLORS[1].color);
  assert.notEqual(recolored.palette.bgFrom, orbit.palette.bgFrom);

  const fallback = resolveArtwork("retired/missing-art");
  assert.equal(fallback.id, FALLBACK_ARTWORK_ID);
  assert.equal(fallback.isFallback, true);

  const pal = artworkPalette("#00a13d");
  assert.ok(contrastRatio("#FFFFFF", pal.bgFrom) >= 7, "white text on dark artwork gradient start");
  assert.ok(contrastRatio("#FFFFFF", pal.bgTo) >= 4.5, "white text on dark artwork gradient end");

  for (const item of BUNDLED_ARTWORKS) {
    const svgPath = join(studentRoot, "assets/artwork", `${item.id}.svg`);
    const pngPath = join(studentRoot, "src/design/artwork/generated", `${item.id.replaceAll("/", "--")}.png`);
    assert.ok(existsSync(svgPath), `Missing artwork SVG ${item.id}`);
    assert.ok(existsSync(pngPath), `Missing artwork PNG ${item.id}`);
  }
  assert.ok(existsSync(join(studentRoot, "assets/artwork/ATTRIBUTION.md")));
});

test("bundled Hugeicons preserve stroke-width 1.5 and have regular + bold PNGs and attribution", () => {
  const svgDir = join(studentRoot, "assets/hugeicons");
  const svgs = readdirSync(svgDir).filter((file) => file.endsWith(".svg"));
  assert.ok(svgs.length >= 20, "Expected curated Hugeicons set");

  for (const file of svgs) {
    const slug = file.replace(/\.svg$/, "");
    const svg = readFileSync(join(svgDir, file), "utf8");
    assert.ok(svg.includes('stroke-width="1.5"'), `${file} must use stroke-width="1.5"`);
    assert.ok(existsSync(join(studentRoot, "src/design/icons/generated", `${slug}.png`)), `Missing ${slug}.png`);
    assert.ok(
      existsSync(join(studentRoot, "src/design/icons/generated/bold", `${slug}.png`)),
      `Missing bold/${slug}.png`,
    );
  }
  assert.ok(existsSync(join(studentRoot, "assets/hugeicons/ATTRIBUTION.md")));
  assert.ok(existsSync(join(studentRoot, "assets/hugeicons/LICENSE.md")));
});

test("root mode retains production bootstrap when not in dev", () => {
  assert.equal(resolveRootMode(false, false), "bootstrap");
  assert.equal(resolveRootMode(false, true), "bootstrap");
  assert.equal(resolveRootMode(true, false), "gallery");
  assert.equal(resolveRootMode(true, true), "bootstrap");
});
