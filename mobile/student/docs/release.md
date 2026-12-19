# Edra Student release prerequisites

The repository builds Edra Student for release without credentials. You need the owner's accounts and keys to sign, distribute and deliver pushes. Keep those materials out of the repository, app configuration and logs. Signing-account changes, TestFlight, App Store and Play submissions are owner-authorized actions.

## Ready in the repository

| Item | State | Check |
|---|---|---|
| Identity | `com.mostafamones.edra.student`, "Edra Student", scheme `edra-student`, version `0.1.0` | `npm run prebuild:verify` |
| iPhone icon | `assets/edra.icon` (Icon Composer; compiled by Xcode 26+) | `prebuild:verify` checks the app icon name |
| Android icon | Adaptive icon with a themed (monochrome) layer, a legacy icon and a notification icon, all generated from the brand mark ([assets/brand](../assets/brand/ATTRIBUTION.md)) | `npm run sync:assets`, then `prebuild:verify` |
| Production bundle | No developer screens, sample data or secret material; public configuration only | `npm run export:verify` |
| Hermes | Release builds compile the bundle to Hermes bytecode | `npm run export:verify` on macOS or x86-64 Linux. On arm64 Linux, use `EXPORT_FLAGS=--no-bytecode`, then compile the exported bundles with the pinned macOS or x86-64 `hermesc` |
| Push client | Registers APNs/FCM device tokens and routes notification taps | [notifications.md](notifications.md) |
| Android release signing | Uses the upload key when its Gradle properties are present, otherwise the debug keystore | `prebuild:verify` |

Version numbers: `ios.buildNumber` and `android.versionCode` are unset, so both default to `1`. Before every store upload after the first, raise them in `app.config.ts`.

## iOS: signing and APNs

1. **Apple Developer team.** The config writes no team. Expo CLI or Xcode chooses one at build time. In Xcode, sign in to the owner's Apple account.
2. **App ID.** Register `com.mostafamones.edra.student` with the Push Notifications capability. Prebuild writes the `aps-environment` entitlement (`development`). Automatic signing adds the capability on the first signed build.
3. **Distribution.** Use an Apple Distribution certificate and an App Store provisioning profile for the same App ID. When an archive is exported for App Store Connect, Xcode sets `aps-environment` to `production` from the distribution profile. Device builds from `npm run ios` and `npm run ios:release` use a development profile, so they produce sandbox push tokens.
4. **APNs key.** Create an APNs Auth Key (`.p8`) in the owner's team. Configure the Worker as described in [web deployment](../../../web/docs/technical/deployment.md): `STUDENT_PUSH_APNS_TEAM_ID`, `STUDENT_PUSH_APNS_KEY_ID`, `STUDENT_PUSH_APNS_PRIVATE_KEY` (a secret) and optionally `STUDENT_PUSH_APNS_BUNDLE_ID`.
5. **APNs environment.** Each Worker sends to one APNs environment. Set `STUDENT_PUSH_APNS_ENV=production` for TestFlight and App Store builds, or `sandbox` for development builds. The dispatcher deletes a device row when APNs rejects its token as `BadDeviceToken`. Tokens sent to the wrong environment are therefore removed. Test each build type against a Worker set to its environment.
6. **App Store Connect.** Create the app record, privacy details and review notes. Camera and photo-library purpose strings are already in the config.

## Android: Firebase, FCM and signing

1. **Firebase app.** In the owner's Firebase project, add an Android app with package `com.mostafamones.edra.student` and download its `google-services.json`. Keep the file outside the repository; `.gitignore` also ignores the name. Then generate the native project with it:

   ```sh
   EDRA_STUDENT_GOOGLE_SERVICES_FILE=/absolute/path/google-services.json npm run prebuild
   ```

   Config resolution fails if the path doesn't exist. Without the variable, Android builds still run, but they don't register a push device: `getDevicePushTokenAsync` needs Firebase, and the adapter returns no token.
2. **FCM sender.** Enable the Firebase Cloud Messaging API (v1). Create a service account that can send messages. Set `STUDENT_PUSH_FCM_PROJECT_ID`, `STUDENT_PUSH_FCM_CLIENT_EMAIL` and `STUDENT_PUSH_FCM_PRIVATE_KEY` (a secret) on the Worker. The project ID must match `google-services.json`. Messages use channel `edra-student-default`, the brand notification icon and the brand colour from the manifest defaults.
3. **Upload key.** The owner generates an upload keystore (for example with `keytool -genkeypair -v -storetype PKCS12 -keyalg RSA -keysize 2048 -validity 10000`) and keeps it outside the repository. Supply these Gradle properties in `~/.gradle/gradle.properties` or as `ORG_GRADLE_PROJECT_<NAME>` environment variables:

   ```properties
   EDRA_STUDENT_UPLOAD_STORE_FILE=/absolute/path/edra-student-upload.p12
   EDRA_STUDENT_UPLOAD_STORE_PASSWORD=…
   EDRA_STUDENT_UPLOAD_KEY_ALIAS=…
   EDRA_STUDENT_UPLOAD_KEY_PASSWORD=…
   ```

   `plugins/with-android-release-signing.cjs` signs release builds with this key when `EDRA_STUDENT_UPLOAD_STORE_FILE` is set. Gradle stops if any of the other three properties is missing. Without them, release builds keep the debug keystore, for local testing only.
4. **Play bundle.** After `npm run prebuild`, run `cd android && ./gradlew bundleRelease` to build the Play App Bundle (`app/build/outputs/bundle/release/app-release.aab`). Confirm the signer with `keytool -printcert -jarfile` before uploading. Enroll in Play App Signing; Google keeps the app signing key, and this key is only the upload key.

## Server and backend

- The push dispatcher stays idle until the APNs/FCM Worker secrets are set. See [web deployment](../../../web/docs/technical/deployment.md) for the variables, the client-secret scan (`npm run check:client-secrets`) and the deploy steps.
- The student migrations are on `main` and apply through the normal reviewed migration path. The disposable GitHub Actions database job verifies them; nothing here applies migrations to a shared database.

## Still needs devices or accounts

- Real push delivery and notification taps on physical iPhone and Android devices, for each APNs environment.
- Signed builds: archive and export on iOS, and the AAB signature on Android. The Gradle signing block is checked as generated text; no JDK or Gradle build has run it here.
- Store review, privacy declarations and the content rating.
