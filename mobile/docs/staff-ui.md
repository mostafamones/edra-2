# Staff UI

This document describes shared visual and loading behavior for the Edra instructor companion in `mobile/staff`.

## Scroll edges

Scrollable staff pages and sheets use the shared scroll-edge primitives. The edges protect content that passes beneath transparent headers and floating controls. They do not change content insets, touch handling, accessibility order, or keyboard behavior.

iOS uses the native soft-edge treatment. Android preserves its native inset and scrolling behavior.

## Sheet identity

Sheets linked to a student, lesson, assessment, or session place the linked record name below the sheet title. The name remains accessible to VoiceOver and TalkBack. A name is not repeated when it is already part of the title.

Linked names must remain fully readable. Sheet titles stay short enough to fit native navigation bars, and long linked names wrap below the title instead of truncating in the bar.

## Sheet surfaces

The sheet navigation bar, scrollable content, bottom inset, and floating controls use one matching surface background. A contrasting surface is allowed only when it is an intentional, documented component treatment.

## Lesson artwork

Lesson artwork appears on larger lesson surfaces where it improves recognition, including lesson headers, access details, and cards with enough space. Compact rows may omit artwork. Artwork uses the shared resolver and fallback behavior and does not cause layout shifts while loading.

## Loading states

Loading states match the geometry of the content they replace. Lists, detail pages, and sheets use their own skeleton layouts for row height, artwork or avatar size, text lines, grouping, and spacing. Shared motion timing and reduced-motion behavior remain centralized.

## Loading adjacent destinations

Feature code loads when needed: a destination's screens initialize the first time it opens, not at launch. Release builds still ship one native bundle, so deferral skips module initialization rather than download. After the visible page is usable, the app may prefetch likely destinations during idle time. The predictor uses only recent in-session navigation, expires quickly, and stays scoped to the current account and academy. Prefetch work never blocks first paint, is cancelled when context changes, and fails silently.

## Filters

Single-dimension filters displayed beneath a search field use the shared `FilterChip` component. Multi-dimensional filters may remain menus when one control needs to choose across several dimensions. Selected, unselected, pressed, disabled, spacing, and accessibility states remain consistent across staff features and platforms.

## Verification

UI changes are reviewed on iOS first. Android verification follows after the iOS direction settles and confirms native scrolling, safe areas, keyboard handling, and accessibility behavior.
