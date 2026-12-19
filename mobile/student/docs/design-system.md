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
- `Icon`: Bundled Hugeicons 1.5 template PNGs in all text settings, plus optional `opticallyCenter` for directional icons (`play`, `search-01`).
- `Hairline` & `ListRow`: Full-width hairline separators and compact interactive rows (`>= 44pt` target). `trailingAction` adds a separate text button beside the row (its own screen reader element and tap target), never a control nested inside the row's press.
- `Button`: Pill buttons (`primary`, `secondary`, `outline`, `ghost`, `destructive`, `banner`), `md` / `sm` sizes, loading and disabled states. Labels wrap, centered, at large Dynamic Type and Android font scales instead of truncating.
- `TextField`: Rounded input with label, optional leading icon or prefix (`+20`), password visibility toggle (`view` / `view-off`), focus state, and inline accessible error row.
- `Sheet`: Controlled (`onClose` must set `visible` to `false`); `dismissDisabled` blocks the close button and every dismissal gesture.
  - iOS: native `pageSheet` modal. The local `EdraSheet` module sizes the initial detent to the content and supports expansion. The native close button uses Liquid Glass on iOS 26+ and a gray button on earlier versions. Rebuild the development client after native changes. Group same-surface rows in `SheetRows` for a single rounded border. React Native disables swipe-down dismissal by default, so the sheet enables it unless `dismissDisabled`; a completed swipe calls `onClose`, and the sheet is presented again if its owner keeps it visible.
  - Android: bottom sheet with scrim, drag handle and back handling, drawn in the app window by `SheetHost` (wrapped once around the navigator in `App.tsx`). A React Native `Modal` would use a separate edge-to-edge dialog window that neither resizes for the keyboard nor reports it, so the sheet sits above the keyboard using React Native's keyboard events instead. Content behind an open sheet is hidden from TalkBack, focus moves to the sheet title, and the top sheet handles back. With `dismissDisabled`, back and scrim taps never close the sheet; a scrim tap still lowers the keyboard. Sheet content keeps the presenting screen's navigation context.
- `StatusBadge`, `InlineFeedback`, `LoadingState`, `SkeletonBlock`, `EmptyState`: Accessible status, loading (reduced-motion aware), feedback, and empty states.
- `ArtworkBanner`: Academy/unit banner using primary-driven OKLCH gradients (`expo-linear-gradient`) with real owner-approved repo artwork and built-in fallback (`abstract/eclipse`). A remote `imageUri` that fails falls back to bundled art; only that URI is skipped, so a later valid URI still loads.

## Asset Provenance & Regeneration

- Fonts: `assets/fonts/ATTRIBUTION.md` (Poppins & Figtree, SIL OFL 1.1)
- Icons: `assets/hugeicons/ATTRIBUTION.md` (Hugeicons Free v4.3.5, stroke 1.5, MIT)
- Illustrations: `assets/illustrations/ATTRIBUTION.md` (prototype exam artwork rasterized by `npm run sync:assets`)
- Artwork: `assets/artwork/ATTRIBUTION.md` (Edra approved artwork catalog)

Run `npm run sync:assets` from `mobile/student` after updating source SVGs to regenerate rasterized PNGs with `@resvg/resvg-js`.

## Development Gallery

In development (`__DEV__`), the [developer menu](infrastructure.md#developer-routes) opens the interactive component gallery (`src/dev/ComponentGallery.tsx`) with live Light/Dark/System switching and a **Bootstrap** button to preview the production bootstrap screen. Production builds (`!__DEV__`) register only the bootstrap route and do not bundle the gallery or other developer screens.
