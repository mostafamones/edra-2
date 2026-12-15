import { ARTWORKS, ARTWORK_SUBJECTS } from "./catalog";
import { normalizeHex, palette, recolor } from "./palette";

export { ARTWORKS, ARTWORK_SUBJECTS };
export { hexToOklch, normalizeHex, oklchToHex } from "./palette";

export { ARTWORK_IDS, FALLBACK_ARTWORK, artworkColorSchema, artworkIdSchema, knownArtworkId, type ArtworkId } from "./schema";

export type Artwork = (typeof ARTWORKS)[number];
export type ArtworkSubject = (typeof ARTWORK_SUBJECTS)[number]["id"];

/** Preset artwork colors. `null` everywhere means the artwork's own color. */
export const ARTWORK_COLORS = [
  { color: "#00a13d", label: "Green" },
  { color: "#2f6fe0", label: "Blue" },
  { color: "#7c4ddb", label: "Violet" },
  { color: "#d6336c", label: "Rose" },
  { color: "#e0661c", label: "Orange" },
] as const;

const looks = new Map<string, ArtworkLook>();
let files: Record<string, string> | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Loads the SVG chunk once; until then looks have no `src` and show only their gradient. */
export function loadArtworkFiles(): Promise<void> {
  loading ??= import("./files").then((module) => {
    files = module.ARTWORK_FILES;
    looks.clear();
    for (const listener of listeners) listener();
  });
  return loading;
}
export const artworkFilesReady = () => files !== null;
export function subscribeArtworkFiles(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const byId = new Map<string, Artwork>(ARTWORKS.map((artwork) => [artwork.id, artwork]));

export function findArtwork(id: string | null | undefined): Artwork | null {
  return (id && byId.get(id)) || null;
}

export type ArtworkLook = {
  /** `data:` URI of the recolored SVG, for an `<img>`; null until the SVGs have loaded. */
  src: string | null;
  /** The palette's card gradient, for the element behind the image. */
  background: string;
  /** The palette's accent, for icons drawn over the gradient. */
  accent: string;
};


/** How an artwork looks in a color; null uses its own. Unknown ids resolve to null. */
export function artworkLook(id: string | null | undefined, color: string | null | undefined): ArtworkLook | null {
  const artwork = findArtwork(id);
  if (!artwork) return null;
  const primary = normalizeHex(color) ?? artwork.primary;
  const key = `${artwork.id}|${primary}`;
  let look = looks.get(key);
  if (!look) {
    const svg = files?.[`./svg/${artwork.id}.svg`];
    const colors = palette(primary);
    look = {
      src: svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(recolor(svg, primary))}` : null,
      background: `linear-gradient(115deg, ${colors["bg-from"]}, ${colors["bg-to"]})`,
      accent: colors.accent,
    };
    looks.set(key, look);
  }
  return look;
}

/** The color a look uses: the chosen one, or the artwork's own. */
export function effectiveArtworkColor(id: string | null | undefined, color: string | null | undefined) {
  return normalizeHex(color) ?? findArtwork(id)?.primary ?? ARTWORK_COLORS[0].color;
}
