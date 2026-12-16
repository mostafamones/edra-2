# edra-document (Android)

Local Expo module that shows one private lesson document, a PDF or an image, inside Edra Student on Android. It uses only the platform: `android.graphics.pdf.PdfRenderer`, `BitmapFactory`, a framework `ListView` and the OkHttp already shipped with React Native (`com.facebook.react:react-android`). It adds no npm or Gradle dependency, opens no external viewer and registers nothing on iOS.

## Usage

Render [`AndroidDocument`](../../src/features/lessons/AndroidDocument.tsx) only on Android:

```tsx
<AndroidDocument url={signedHttpsUrl} onFailure={(reason) => showDocumentError(reason)} />
```

- It fills its parent (`flex: 1`) and shows `LoadingState` until the first page can render.
- `onFailure(reason)` is called at most once per URL. `reason` is `invalid` (not HTTPS, or credentials in the URL), `network` (transfer failed, timed out or was cancelled), `http` (status other than 200, including every redirect), `tooLarge` (over 25 MB) or `unsupported` (not a PDF or decodable image, a password-protected or corrupt PDF, or no pages). The parent shows the error and any retry.
- A new `url` (for example after the parent signs it again) cancels the previous load and starts over at 100% zoom. Unmounting cancels the transfer and frees every page.
- The parent owns authorization, signed-URL expiry, unmounting on account or academy changes and the iOS viewer.

The lower-level `loadEdraDocumentView()` in `index.ts` resolves the native view on first use, so importing the module on iOS is safe.

## Behavior

| Area | Behavior |
| --- | --- |
| Download | A dedicated OkHttp client (never React Native's shared one): HTTPS only, no cookie jar, no HTTP cache, no redirects, no automatic retry. Connect timeout 15 s, read 30 s, whole call 120 s. A declared or streamed body over 25 MB is rejected. |
| Privacy | The URL is never logged, and no failure carries it (OkHttp exceptions are replaced by a reason code). No share, save, copy, print, open-with or long-press action exists. |
| Temporary file | Written to `cacheDir/edra-document/` (app-private), then unlinked as soon as the PDF descriptor is open or the image is decoded, and on every failure or cancellation. Files left by a killed process are removed when the module starts. Nothing remains on disk while the document is shown. |
| Format | Detected from the file's leading bytes (`%PDF-` in the first kilobyte), not the server's content type. Anything else must decode with `BitmapFactory` (JPEG, PNG, WebP, GIF first frame; HEIF on Android 9+). |
| Rendering | Pages render lazily on one worker thread at the current zoom width, bounded to 4 megapixels each, on white paper. An LRU cache holds rendered pages (an eighth of the heap, 8–48 MB); `ListView` recycles offscreen pages. Images are downsampled to the same bound. |
| Zoom | Pinch (100–300%) or double-tap (100% ↔ 200%) around the touch point. A zoomed document pans horizontally. Pages render again at the settled zoom. |
| Accessibility | Each page is a TalkBack element labelled "Page {page} of {count}"; the list is labelled "Document" and scrolls with TalkBack gestures. The loading state uses the design system's `LoadingState`, which follows the system font scale. |
| Platform | minSdk 24 (Expo SDK 58 default). Only APIs available on API 24 are used. |

## Autolinking

`expo-module.config.json` declares `expo.modules.edradocument.EdraDocumentModule` for Android only. Expo autolinking discovers `modules/` (the default `nativeModulesDir`). Check it with:

```sh
npx expo-modules-autolinking resolve --platform android --json   # lists edra-document
npx expo-modules-autolinking resolve --platform apple --json     # does not
```

A new native module requires `npm run prebuild` and a rebuilt development client (`npm run native:check -- android` exits 2).

## Verification

Static checks (`npm run typecheck`, autolinking resolution) cover the JavaScript side. The Kotlin compiles only in an Android build. Verify on an Android device or emulator: a multi-page PDF, a JPEG or PNG, a large scanned PDF near 25 MB, an over-limit file, a redirecting URL, an expired URL (`http`), airplane mode (`network`), a password-protected PDF (`unsupported`), pinch and double-tap zoom, TalkBack page labels and scrolling, leaving the screen during download (no file left in `cacheDir/edra-document/`), and memory while scrolling a long PDF.
