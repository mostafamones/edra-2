import { z } from "zod";

import { ARTWORKS } from "./catalog";

export type ArtworkId = (typeof ARTWORKS)[number]["id"];

export const ARTWORK_IDS = ARTWORKS.map((artwork) => artwork.id) as [ArtworkId, ...ArtworkId[]];

/** Stored colors are lowercase `#rrggbb`, matching the database checks. Null means the artwork's own color. */
export const artworkColorSchema = z.string().trim().toLowerCase().regex(/^#[0-9a-f]{6}$/, "Choose a valid color").nullable();
export const artworkIdSchema = z.enum(ARTWORK_IDS, "Choose an artwork");

/** A stored id still in the bundled catalog; retired or unknown ids read as null. */
export function knownArtworkId(id: string | null | undefined): ArtworkId | null {
  return id && (ARTWORK_IDS as readonly string[]).includes(id) ? (id as ArtworkId) : null;
}

/** The artwork shown when a required banner's stored id is no longer in the catalog. */
export const FALLBACK_ARTWORK: ArtworkId = ARTWORKS.find((artwork) => artwork.subject === "abstract")?.id ?? ARTWORK_IDS[0];
