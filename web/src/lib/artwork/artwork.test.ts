import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

import { palette as galleryPalette, recolor as galleryRecolor } from "../../../../artwork-gallery/palette.mjs";
import { ARTWORKS, ARTWORK_IDS, artworkLook, effectiveArtworkColor, FALLBACK_ARTWORK, knownArtworkId, loadArtworkFiles } from ".";
import { palette, recolor } from "./palette";

const migration = readFileSync(new URL("../../../supabase/migrations/20261222120000_academy_section_artwork.sql", import.meta.url), "utf8");

describe("artwork library", () => {
  beforeAll(() => loadArtworkFiles());

  it("has unique, well-formed ids and an abstract fallback", () => {
    expect(new Set(ARTWORK_IDS).size).toBe(ARTWORKS.length);
    for (const id of ARTWORK_IDS) expect(id).toMatch(/^[a-z]+\/[a-z0-9-]+$/);
    expect(FALLBACK_ARTWORK.startsWith("abstract/")).toBe(true);
    expect(knownArtworkId("physics/atom")).toBe("physics/atom");
    expect(knownArtworkId("physics/retired")).toBeNull();
  });

  it("renders every artwork and recolors it to a chosen primary", () => {
    for (const { id } of ARTWORKS) {
      const own = artworkLook(id, null)!;
      expect(own.src?.startsWith("data:image/svg+xml")).toBe(true);
      expect(decodeURIComponent(own.src!)).toContain('viewBox="0 0 200 200"');
      expect(artworkLook(id, "#2f6fe0")!.src).not.toBe(own.src);
    }
    expect(artworkLook("physics/retired", null)).toBeNull();
    expect(effectiveArtworkColor("physics/atom", null)).toBe(ARTWORKS.find(a => a.id === "physics/atom")!.primary);
    expect(effectiveArtworkColor("physics/atom", "#2f6fe0")).toBe("#2f6fe0");
  });

  it("matches the gallery's palette and recoloring", () => {
    for (const primary of ["#14b8c4", "#2f6fe0", "#d6336c", "#808080"]) expect(palette(primary)).toEqual(galleryPalette(primary));
    const svg = `<svg viewBox="0 0 200 200" data-primary="#14b8c4"><circle fill="${(galleryPalette("#14b8c4") as Record<string, string>).mid}"/></svg>`;
    expect(recolor(svg, "#7c4ddb")).toBe(galleryRecolor(svg, "#7c4ddb"));
  });

  it("gives the migration's default-banner snapshot exactly the catalog, per subject", () => {
    const cases = [...migration.matchAll(/when '([a-z]+)' then array\[([^\]]*)\]/g)];
    const snapshot = Object.fromEntries(cases.map(([, subject, list]) => [subject, [...list.matchAll(/'([^']+)'/g)].map(m => m[1])]));
    const catalog: Record<string, string[]> = {};
    for (const { id, subject } of ARTWORKS) (catalog[subject] ??= []).push(id);
    expect(snapshot).toEqual(catalog);
  });
});
