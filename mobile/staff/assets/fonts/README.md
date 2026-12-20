# Bundled fonts

Loaded at launch by `src/design/fonts.ts` (expo-font); the system font remains the fallback for any glyph these
fonts lack (Arabic and other scripts), so no Arabic font is bundled.

| File | Family | Source | License |
| --- | --- | --- | --- |
| Poppins-Medium.ttf, Poppins-SemiBold.ttf | Poppins 4.003 | https://github.com/google/fonts/tree/main/ofl/poppins | SIL OFL 1.1, Poppins-OFL.txt |
| Figtree-Regular.ttf, Figtree-Medium.ttf, Figtree-SemiBold.ttf | Figtree | https://github.com/erikdkennedy/figtree (fonts/ttf) | SIL OFL 1.1, Figtree-OFL.txt |

The web loads the same families from @fontsource (`web/src/routes/__root.tsx`). SHA-256:

```
358a4de79ae6c3fd7c6a54fcd778c1101ba376af75b8463e715df6988387bc19  Figtree-Medium.ttf
448d74e778cc9774db27bd86cf451bba982b2e4dc348f610390eb6e3439cf6ca  Figtree-Regular.ttf
35fc4508d627f8402a7d5ae91d842d1adb36846eea902c0a849642afecd0ac74  Figtree-SemiBold.ttf
90373e7d838d32468438fc3e152dca0bdb12edcab99ea639f158790b1ba1fd05  Poppins-Medium.ttf
d3bf1bdaf0550e83da9ac0b1d1d9fe6db086835a83aa28578e609a394b9a0286  Poppins-SemiBold.ttf
```
