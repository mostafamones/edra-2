# Edra Student Design System

Reusable, accessible React Native primitives for iOS and Android under `src/design/`.

## Foundations

- **Theme (`ThemeProvider`, `useTheme`)**: Supports `light`, `dark` (true-black `#000000` canvas) and `system` appearances, plus live `reducedMotion` and `boldText` accessibility hooks.
- **Colors (`src/design/tokens/colors.ts`)**: Provisional semantic palette derived from web OKLCH tokens (`web/src/styles/globals.css`), with WCAG AA contrast on both light and true-black dark surfaces. Status tokens (`neutral`, `success`, `warning`, `info`, `danger`) always pair color with icon and text.
- **Typography (`src/design/tokens/typography.ts`)**:
  - Headings: `Poppins` (`display`, `title`, `section`, `cardTitle`)
  - Body & labels: `Figtree` (`body`, `bodyMedium`, `bodyStrong`, `label`, `caption`, `overline`)
  - Native chrome: Platform system font (`chromeTitle`, `chromeAction`, `chromeTab`)
  - Arabic glyphs fall back automatically to OS Arabic fonts (SF Arabic / Noto Sans Arabic). All text scales with Dynamic Type / Android font scaling.
- **Spacing & Layout (`src/design/tokens/spacing.ts`)**: `SPACING`, `RADII`, and `LAYOUT` (`screenInset: 16`, `minTapTarget: 44`, `hairlineWidth: StyleSheet.hairlineWidth`).

## Components

Import from `src/design/index.ts`:

- `Text`: Semantic text primitive; heading roles set `accessibilityRole="header"`.
- `Icon`: Bundled Hugeicons 1.5 template PNGs with automatic stroke-2.0 swap when iOS Bold Text is enabled, plus optional `opticallyCenter` for directional icons (`play`, `search-01`).
- `Hairline` & `ListRow`: Full-width hairline separators and compact interactive rows (`>= 44pt` target).
- `Button`: Pill buttons (`primary`, `secondary`, `outline`, `ghost`, `destructive`, `banner`), `md` / `sm` sizes, loading and disabled states.
- `TextField`: Rounded input with label, optional leading icon or prefix (`+20`), password visibility toggle (`view` / `view-off`), focus state, and inline accessible error row.
- `Sheet`: Native `pageSheet` modal on iOS; bottom-anchored sheet with scrim, drag handle, and back-button handling on Android.
- `StatusBadge`, `InlineFeedback`, `LoadingState`, `SkeletonBlock`, `EmptyState`: Accessible status, loading (reduced-motion aware), feedback, and empty states.
- `ArtworkBanner`: Academy/unit banner using primary-driven OKLCH gradients (`expo-linear-gradient`) with real owner-approved repo artwork and built-in fallback (`abstract/eclipse`).

## Asset Provenance & Regeneration

- Fonts: `assets/fonts/ATTRIBUTION.md` (Poppins & Figtree, SIL OFL 1.1)
- Icons: `assets/hugeicons/ATTRIBUTION.md` (Hugeicons Free v4.3.5, stroke 1.5, MIT)
- Artwork: `assets/artwork/ATTRIBUTION.md` (Edra approved artwork catalog)

Run `npm run sync:assets` from `mobile/student` after updating source SVGs to regenerate rasterized PNGs with `@resvg/resvg-js`.

## Development Gallery

In development (`__DEV__`), the [developer menu](infrastructure.md#developer-routes) opens the interactive component gallery (`src/dev/ComponentGallery.tsx`) with live Light/Dark/System switching and a **Bootstrap** button to preview the production bootstrap screen. Production builds (`!__DEV__`) register only the bootstrap route.
