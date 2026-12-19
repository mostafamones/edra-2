# Approved Artwork Attribution

Curated academy and unit banner artworks for Edra Student.

- **Upstream source:** Edra owner-approved artwork catalog (`web/src/lib/artwork/svg/`, exported from `artwork-gallery/` and approved in `artwork-gallery/reviews.json`)
- **License:** Proprietary Edra repository artwork (internal product assets)
- **Bundled artworks:**
  - `abstract/eclipse.svg` (canonical built-in fallback, matching `FALLBACK_ARTWORK` in `web/src/lib/artwork/schema.ts`)
  - `physics/orbit.svg` ("Circular motion")
  - `physics/atom.svg` ("Atom")
  - `languages/open-book.svg` ("Essay structure")
  - `mathematics/unit-circle.svg` ("Unit circle")
  - `chemistry/flask.svg` ("Erlenmeyer flask")
  - `biology/double-helix.svg` ("Double helix")
  - `coding/algorithms.svg` ("Algorithms and Flow")

## Regeneration

Run from `mobile/student`:

```sh
npm run sync:assets
```

`scripts/sync-assets.mjs` uses `@resvg/resvg-js` to rasterize each 200×200 SVG into a crisp 400×400 transparent PNG under `src/design/artwork/generated/`.
