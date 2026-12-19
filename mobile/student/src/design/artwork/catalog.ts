import { artworkPalette, normalizeHex, type ArtworkPalette } from "./palette.ts";

export type BundledArtworkId =
  | "abstract/eclipse"
  | "physics/orbit"
  | "physics/atom"
  | "languages/open-book"
  | "mathematics/unit-circle"
  | "chemistry/flask"
  | "biology/double-helix"
  | "coding/algorithms";

export type ArtworkMeta = Readonly<{
  id: BundledArtworkId;
  subject: string;
  title: string;
  primary: string;
}>;

/** Curated subset of owner-approved Edra artworks bundled for native rendering. */
export const BUNDLED_ARTWORKS: readonly ArtworkMeta[] = [
  { id: "abstract/eclipse", subject: "abstract", title: "Solar Eclipse", primary: "#8b5cf6" },
  { id: "physics/orbit", subject: "physics", title: "Circular motion", primary: "#2f9e62" },
  { id: "physics/atom", subject: "physics", title: "Atom", primary: "#14b8c4" },
  { id: "languages/open-book", subject: "languages", title: "Essay structure", primary: "#7c5cd6" },
  { id: "mathematics/unit-circle", subject: "mathematics", title: "Unit circle", primary: "#3b82f6" },
  { id: "chemistry/flask", subject: "chemistry", title: "Erlenmeyer flask", primary: "#14b8a6" },
  { id: "biology/double-helix", subject: "biology", title: "Double helix", primary: "#0ea5e9" },
  { id: "coding/algorithms", subject: "coding", title: "Algorithms and Flow", primary: "#8b5cf6" },
] as const;

export const ARTWORK_PRESET_COLORS = [
  { color: "#00a13d", label: "Green" },
  { color: "#2f6fe0", label: "Blue" },
  { color: "#7c4ddb", label: "Violet" },
  { color: "#d6336c", label: "Rose" },
  { color: "#e0661c", label: "Orange" },
] as const;

/** Canonical built-in fallback matching `FALLBACK_ARTWORK` in `web/src/lib/artwork/schema.ts`. */
export const FALLBACK_ARTWORK_ID: BundledArtworkId = "abstract/eclipse";

const byId = new Map<string, ArtworkMeta>(BUNDLED_ARTWORKS.map((item) => [item.id, item]));

export function findBundledArtwork(id: string | null | undefined): ArtworkMeta | null {
  return (id && byId.get(id)) || null;
}

export type ResolvedArtwork = Readonly<{
  id: BundledArtworkId;
  title: string;
  primary: string;
  palette: ArtworkPalette;
  isFallback: boolean;
}>;

/**
 * Resolves an artwork id + optional primary color override.
 * Unknown or missing ids fall back cleanly to `FALLBACK_ARTWORK_ID` (with optional custom color preserved).
 */
export function resolveArtwork(
  id: string | null | undefined,
  color?: string | null | undefined,
): ResolvedArtwork {
  const matched = findBundledArtwork(id);
  const meta = matched ?? byId.get(FALLBACK_ARTWORK_ID)!;
  const primary = normalizeHex(color) ?? (matched ? meta.primary : ARTWORK_PRESET_COLORS[0].color);
  return {
    id: meta.id,
    title: meta.title,
    primary,
    palette: artworkPalette(primary),
    isFallback: !matched,
  };
}

/**
 * The remote artwork URI to show, or `null` for the bundled fallback. Only URIs that failed to load are
 * skipped, so a later valid URI is always tried.
 */
export function remoteArtworkUri(imageUri: string | null | undefined, failed: ReadonlySet<string>): string | null {
  return imageUri && !failed.has(imageUri) ? imageUri : null;
}
