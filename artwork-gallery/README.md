# Artwork gallery

A local development gallery for Edra's vector artwork library. The artwork will later be used for academy banners and lesson unit artwork. Agents add candidates here, and the owner approves or rejects them. Only approved artwork is used.

## Run

```sh
node artwork-gallery/serve.mjs          # http://127.0.0.1:4320 (set PORT to change)
node artwork-gallery/serve.mjs --check  # validate every artwork; exits non-zero on problems
```

The gallery requires Node only and has no dependencies or build step.

In the gallery you can filter by subject, agent and review status, and switch between the **Banner** preview (as on Home) and the **Tile** preview (as a unit thumbnail). You can try any primary color on one card or across all of them. **Approve** and **Reject** write to `reviews.json`; clicking the active choice again returns the artwork to pending. Color previews are not saved.

## Layout

```
artwork-gallery/
  artworks/<agent>/<subject>/<slug>.svg   one folder per agent
  subjects.json                           subject ids and names
  reviews.json                            owner decisions (owner only)
  palette.mjs                             primary color → palette, recoloring, color checks
  serve.mjs, index.html                   gallery
```

## Adding artwork as an agent

1. Work only in your own folder, `artworks/<agent>/`, such as `artworks/claude/`. Use a lowercase-hyphenated agent name. Never edit or delete another agent's files.
2. Save each piece as `artworks/<agent>/<subject>/<slug>.svg`. The subject must be an id from `subjects.json`; add a subject there only when the owner asks for it.
3. Never edit `reviews.json`. Only the owner records approvals.
4. Run `node artwork-gallery/serve.mjs --check` and fix every problem before you finish.

## Artwork format

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" data-title="Atom" data-primary="#14b8c4">
```

- `viewBox` is exactly `0 0 200 200`. The background is transparent; the card behind it uses the palette's `bg-from` → `bg-to` gradient at 115°.
- `data-title` is the display name. `data-primary` is the default primary color as `#rrggbb`.
- **Every color must be a palette role for `data-primary`**, or `#ffffff`/`#000000`. Get the values from `palette(primary)` in `palette.mjs`. This lets `recolor()` change one primary color so the whole artwork follows. The check rejects any other color.
- Use opacity, `fill-opacity` and `stop-opacity` for transparency rather than new colors.
- Avoid scripts, event handlers, `<image>`, `<foreignObject>`, `<text>` (draw letters as paths) and external references. Gradient and pattern ids only need to be unique within the file.
- Keep files under 40 KB.

### Palette roles

| Role | Use |
|---|---|
| `bg-from`, `bg-to` | Card background gradient (not normally used inside the SVG) |
| `ink` | Brightest highlight, orb centers |
| `accent` | Main thin strokes and outlines |
| `light` | Dot grid, secondary strokes |
| `mid`, `base` | Body fills, gradient middles |
| `deep`, `shade` | Gradient ends, shadows |
| `a-*`, `b-*`, `c-*` | `light`/`mid`/`deep` at hue +70°, +180° and −70° for multi-color pieces |

### Style

Match the existing set: a faint 14px dot grid, thin `0.8` strokes for orbits, guides and rings, and one glowing radial-gradient focal object (`cx=".28" cy=".2" r=".8"`, `ink` → `mid` → `deep`). Add a soft halo circle behind it and two or three four-point sparkles. Center the composition around `(100, 100)` inside the `200×200` `viewBox` so it sits centered in the tile variant (the banner layout positions the SVG on the right automatically), and keep the focal subject recognizable at thumbnail size.

## Using approved artwork

- `GET /api/approved` returns approved artwork that passes the checks.
- `GET /art/<agent>/<subject>/<slug>.svg?primary=%23rrggbb` returns an artwork recolored to any primary.
- Code can import `recolor(svgText, primary)` and `palette(primary)` from `palette.mjs` directly. Treat `reviews.json` entries with `"status": "approved"` as the source of truth.
- The web app bundles its own copy: after approving or rejecting artwork, run `node scripts/artwork-export.mjs` from `web/`. It copies the approved SVGs to `web/src/lib/artwork/svg/<subject>/<slug>.svg` and regenerates `catalog.ts`; the web id is `<subject>/<slug>`, so slugs must stay unique across agents. The default-banner migration holds a snapshot of the ids per subject, and `web/src/lib/artwork/artwork.test.ts` fails until a newer migration updates that snapshot (`edra_private.default_artwork`). Stored ids that leave the catalog are not rewritten: a banner reads as the fallback artwork and a section as no artwork.
