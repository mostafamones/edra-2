# Edra brand mark

The Edra Courtyard mark (arch, student and open book), used for the Edra Student Android launcher and notification icons.

- **Source:** the owner-directed Courtyard mark from the Public landing page and brand work (branch `ui/landing-page-redesign`, `web/src/modules/marketing/brand.tsx`), exported as a standalone SVG on 2026-12-19. `edra-mark.svg` is that export, unmodified: its geometry matches the landing page component, and its fill `#258960` is the brand green.
- **iPhone:** `../edra.icon` (Icon Composer) uses the same SVG on a `#258960` background with a soft light gradient on the mark. The Android icons match those colours (gradient stops `#E1D6DB` → `#F9EEF3`, converted from display-p3).
- **License:** proprietary Edra brand artwork owned by the project owner. It is not third-party and not covered by the Hugeicons license. Brand logos are exempt from the Hugeicons icon rules.
- **Status:** the owner chose this mark for the mobile app icons. The canonical brand reference is [`docs/engineering/brand.md`](../../../../docs/engineering/brand.md).

## Generated files

`android/` is generated from `edra-mark.svg`; never edit it by hand. Run from `mobile/student`:

```sh
npm run sync:assets
```

| File | Use | Geometry |
|---|---|---|
| `android/adaptive-foreground.png` | `android.adaptiveIcon.foregroundImage` over the `#258960` `backgroundColor` | 1024 px (108dp canvas); light gradient mark; its farthest point is 30dp from the centre, inside the 33dp safe-zone radius |
| `android/adaptive-monochrome.png` | `android.adaptiveIcon.monochromeImage` (Android 13+ themed icons) | Same placement as the foreground, white on transparent; the system uses only the alpha channel |
| `android/icon.png` | `android.icon` (legacy launchers on API 24–25) | 1024 px full-bleed square: brand green with the light mark, at the proportions of the 72dp visible area |
| `android/notification-icon.png` | `expo-notifications` `icon` (status bar and FCM default) | 96 px (24dp), white on transparent, mark fits a 20dp square |

iOS uses `../edra.icon` (`ios.icon`); these PNGs are Android-only.
