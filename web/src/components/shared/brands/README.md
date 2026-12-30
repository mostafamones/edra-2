# Brand assets

Retrieved 2026-11-02 from the brands' own sites and CDNs. The files in `assets/` are unchanged downloads, served locally through Vite. The SVG wrappers retain the existing size, class and accessibility props. Colors come from the artwork; no third-party icon library supplies these marks.

| Mark | Official source and provenance | SHA-256 |
| --- | --- | --- |
| WhatsApp | [SVG](https://static.whatsapp.net/rsrc.php/y1/r/FJbTMJqMap7.svg), linked as the favicon by [whatsapp.com](https://www.whatsapp.com/) | `1ab6db0cc2eb55d911f151b0aa339c55b6b225efcceddb8ff2050cab1410e347` |
| Facebook | [PNG](https://www.facebook.com/images/fb_icon_325x325.png), Facebook's own image endpoint | `a3c4f14c54929f56a44c8d7a551ad1b40c3f9fa8369da3a7a2b218f9d9831597` |
| Instagram | [WebP](https://static.cdninstagram.com/rsrc.php/yr/r/rzWiSjZRxk5.webp), linked as the default icon by [instagram.com](https://www.instagram.com/) | `5ea73220ab5bda046e21d3f0cba26eafadeb3cc2bbd07a91978774048c84b6ee` |
| TikTok | `TikTok_Icon_Black_Circle.png` from the [official logo pack](https://sf16-va.tiktokcdn.com/obj/eden-va2/uvzhqeh7nuhd/tt4d/logo-pack.zip), linked by the [developer design guidelines](https://developers.tiktok.com/docs/en/getting-started-design-guidelines) | `a21b43e31bb9def6d01c8c433a577353ae3efc8003a6257e8f3db3fd2dc94e61` |
| Google Maps | [WebP](https://www.gstatic.com/marketing-cms/assets/images/1b/21/a9543d8e4eb694200ddba538d536/googlemaps-pin.webp=n-w64-h73-fcrop64=1,0000110cffffeef4-rw), used by [Google Maps' official page](https://www.google.com/maps/about/) | `37e23a477fc0d69ce291206f3ae24f7f803890cef724d492f610a25e114d8cb6` |
| Google G | Four colored paths extracted unchanged from the [Google-hosted Firebase UI SVG](https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg), preserving the existing Google sign-in appearance | Original SVG: `cbe9772630b9b72daf7c14eab28c6c86f88e07da9cb08487544e022e385ede1f` |

Trademarks remain their owners' property. Source availability is not a trademark license. Applicable guidance: [Meta Brand Resources](https://about.meta.com/brand/), [TikTok design guidelines](https://developers.tiktok.com/docs/en/getting-started-design-guidelines), [Google Identity branding](https://developers.google.com/identity/branding-guidelines), and [Google geo guidelines](https://about.google/brand-resource-center/products-and-services/geo-guidelines/). TikTok's guidelines require prior written permission for logo use; retaining an existing product contact mark does not establish that permission.

The official artwork replaces the earlier Simple Icons copies. Contact marks therefore have some visible differences, particularly TikTok's colored circular asset and Google's multicolor map pin. Compare them in the owner's running application; that visual check has not yet run.

## Outline WhatsApp mark

The owner asked (2026-12-29) for the real WhatsApp mark in the staff sidebar, matching the sidebar's color and stroke weight. `outline.ts` is built from the Simple Icons WhatsApp path in `mono.tsx` as a Hugeicons-format icon. The bubble is the mark's outer contour, scaled to the ring's centre line and drawn as a 1.5 round-joined stroke, so the ring and tail have one thickness. Its tail tip is pulled 9% toward the tail's base to soften it. The handset is the mark's filled handset at 90%, with `strokeOpacity: 0` hiding the stroke `HugeiconsIcon` adds.

## Monochrome contact marks

The owner asked (2026-12-28) for one uniform, single-color style for the academy profile's contact list instead of the colored assets above. `mono.tsx` holds those marks: the single `path` of each icon from [Simple Icons](https://simpleicons.org/) 16.41.0, licensed CC0-1.0, drawn in `currentColor`. The colored assets above stay in use everywhere else (for example the WhatsApp buttons in sign-in and parent linking). The same trademark notes apply.

| Mark | Source file | SHA-256 of the source SVG |
| --- | --- | --- |
| WhatsApp | `simple-icons@16.41.0/icons/whatsapp.svg` | `8fb209a53a61618c3483594b3e070481a35575d6aaecbe00a6fe386670c8fb1c` |
| Facebook | `simple-icons@16.41.0/icons/facebook.svg` | `b06d18d844ed621b89faffb1a33440cc0ec4f1ffea9f36191f50db19a47c59a6` |
| Instagram | `simple-icons@16.41.0/icons/instagram.svg` | `f53af2d1fc5292ba1433b5c1faf50005ce6a997fa302d1816989929f379a59dc` |
| TikTok | `simple-icons@16.41.0/icons/tiktok.svg` | `6f54ac8d325faacea8935bdc44cbed60206a6b408641799e5fea1cba7c1a0af7` |
| Google Maps | `simple-icons@16.41.0/icons/googlemaps.svg` | `26bfa6c871fba0bbd47d931e408b3e704abdcc1693353cc8f9d1846c2faaa732` |

## AI provider marks

The owner asked (2026-12-29) for the assistant's provider mark in Account → Connected assistants (ChatGPT, Claude, Gemini; other assistants keep the generic Hugeicons AI icon). `mono.tsx` holds them in the same `currentColor` style as the contact marks, using each icon's single `path` from Simple Icons (CC0-1.0). OpenAI's mark left Simple Icons in 16.0.0, so it comes from 15.22.0, the last release that includes it. The same trademark notes apply.

| Mark | Source file | SHA-256 of the source SVG |
| --- | --- | --- |
| OpenAI | `simple-icons@15.22.0/icons/openai.svg` | `2b4a04ddc2395b20d168694d3850ce2050a702c4a0cdeb4d8b31b9a970481a8c` |
| Anthropic | `simple-icons@16.41.0/icons/anthropic.svg` | `1cc599f6ebce2016dc388cf84e54a52c6b13487655c7e243554d654c7bce1882` |
| Google Gemini | `simple-icons@16.41.0/icons/googlegemini.svg` | `a6228d8846040401e941a39ed17459785e8324dbb7b870ce84233c9b3e9863a0` |
