# Android launcher and notification icons

Generated from the staff mark in `../Edra.icon/Assets/edra-staff.svg`, the iPhone Icon Composer source. Never edit these PNGs by hand; run from `mobile/staff`:

```sh
npm run sync:android-icons            # render
node scripts/android-icons.mjs --check  # part of npm run check
```

| File | Use | Geometry |
|---|---|---|
| `adaptive-foreground.png` | `android.adaptiveIcon.foregroundImage` over the `#258960` `backgroundColor` | 1024 px (108dp canvas), light `#EDEDF8` mark; its farthest point is 30dp from the centre, inside the 33dp safe zone |
| `adaptive-monochrome.png` | `android.adaptiveIcon.monochromeImage` (Android 13+ themed icons) | Same placement, white on transparent; the system uses only the alpha channel |
| `icon.png` | `android.icon` (legacy launchers on API 24–25) | 1024 px full-bleed square: brand green with the light mark, at the proportions of the 72dp visible area |
| `notification-icon.png` | `expo-notifications` `icon` (status bar and FCM default) | 96 px (24dp), white on transparent, mark within a 20dp square |

The colours are the `.icon` file's display-p3 values converted to sRGB. The mark is proprietary Edra brand artwork, exempt from the Hugeicons icon rules (see [brand](../../../../docs/engineering/brand.md)).
