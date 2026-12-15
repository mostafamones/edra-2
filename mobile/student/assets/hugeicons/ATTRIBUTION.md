# Hugeicons Attribution

Ordinary application icons for Edra Student.

- **Upstream source:** Hugeicons Free (`@hugeicons/core-free-icons`, https://hugeicons.com)
- **Version:** `4.3.5`
- **Stroke width:** `1.5` (with `2.0` bold variant generated for iOS Bold Text accessibility)
- **License:** MIT License (`LICENSE.md`)

## Regeneration

Run from `mobile/student`:

```sh
npm run sync:assets
```

`scripts/sync-assets.mjs` uses the pinned `@resvg/resvg-js` devDependency to rasterize the source SVGs into 96×96 template PNGs under `src/design/icons/generated/` (regular 1.5 and `bold/` 2.0) for React Native `Image` tinting without a runtime SVG dependency.
