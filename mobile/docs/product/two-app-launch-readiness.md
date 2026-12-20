# Two-App Mobile Launch Readiness Checklist (Staff & Student)

> **Research snapshot:** Based on `origin/main` commit `cd3e1f40` (2026-12-20).
> **Legal notice:** This document is a technical and store-policy research checklist, **not legal advice**. Privacy policies, terms of service, minors' consent flows, data-retention rules, regional privacy compliance (e.g., Egyptian Personal Data Protection Law, GDPR/UK GDPR, COPPA), EU Digital Services Act (DSA) trader disclosures, and copyright/takedown terms require review and sign-off by the owner and qualified legal counsel.

## How to read this document

Every requirement is separated into three buckets:

1. **Confirmed repository facts** — verified directly in `origin/main` (`cd3e1f40`) without assuming unreleased branches or deployed environments. *(Note: On `origin/main`, the staff app lives in `mobile/react-native/` and the student app lives in `mobile/student/`. Active development branches may rename `mobile/react-native/` to `mobile/staff/`.)*
2. **External store & legal requirements (Owner / Legal decisions)** — Apple App Store, Google Play, and regulatory obligations that cannot be decided in code alone.
3. **Implementation tasks** — concrete engineering, configuration, web, or CI changes still required in the repository before store submission.

---

## 1. Confirmed repository baseline (`origin/main` @ `cd3e1f40`)

| Dimension | Staff App (`mobile/react-native/`) | Student App (`mobile/student/`) | Shared Web / Backend (`web/`) |
|---|---|---|---|
| **Toolchain** | Expo SDK `58.0.26`, RN `0.88.1`, React `19.3.0`, Hermes, New Architecture (`package.json`) | Expo SDK `58.0.26`, RN `0.88.1`, React `19.3.0`, Hermes, New Architecture (`package.json`) | TanStack Start on Cloudflare Workers (`web/wrangler.jsonc`), cloud Supabase |
| **OS targets** | iOS `17.0+` (`supportsTablet: false`), Android `minSdk 24`, `targetSdk 36`, `compileSdk 37` (`README.md`) | iOS `17.0+` (`supportsTablet: false`), Android `minSdk 24`, `targetSdk 36`, `compileSdk 37` (`app.config.ts`) | N/A |
| **Current identifiers** | Name: `"Edra RN"`, slug: `edra-instructor`, scheme: `edra-rn`, default ID: `com.mostafamones.edra.rn`, upgrade release ID: `com.mostafamones.edra` (`app.config.ts`) | Name: `"Edra Student"`, slug: `edra-student`, scheme: `edra-student`, ID: `com.mostafamones.edra.student` (`src/appIdentity.ts`, `app.config.ts`) | Canonical origins: `EDRA_MARKETING_ORIGIN`, `EDRA_APP_ORIGIN`, `EDRA_LEARN_ORIGIN` (`web/docs/technical/routing.md`) |
| **Version / build** | `version: "0.1.0"`; `ios.buildNumber` & `android.versionCode` unset (default `1`) | `version: "0.1.0"`; `ios.buildNumber` & `android.versionCode` unset (default `1`) (`docs/release.md`) | N/A |
| **App icons** | iOS `assets/Edra.icon`; **no Android icon/adaptive icon configured in `app.config.ts`** | iOS `assets/edra.icon`; Android adaptive + monochrome + legacy + notification icons (`npm run sync:assets`) | Shared brand still pending agency sign-off (`docs/engineering/brand.md`) |
| **Release signing** | iOS team unset unless `EDRA_IOS_IDENTITY=upgrade` (`39YK2DQP92`); **Android release uses debug keystore (no upload-signing plugin)** | iOS team unset; Android release signing plugin (`plugins/with-android-release-signing.cjs`) via Gradle properties | N/A |
| **Authentication** | Phone/password sign-in via Supabase (`modules/edra-auth`, iOS Keychain / Android SecureStore); **no in-app account creation** | Phone/password sign-in, **in-app account creation** (WhatsApp inbound verification + 6-digit code fallback), password recovery (`docs/authentication.md`) | Cookie authority (web) + Bearer API (v1); recovery-only tokens rejected (`web/docs/technical/deployment.md`) |
| **Account deletion** | **Not implemented in staff mobile UI** | **Implemented in-app** (`SecurityScreen.tsx` -> `POST /api/v1/student/account/deletion`, phrase `"delete my account"`, clears local stores & signs out) | Server deletion (`web/src/modules/account/actions.server.ts`); blocks academy owners until academies are transferred or deleted. **No public unauthenticated web deletion request page.** |
| **Permissions** | iOS Camera (`NSCameraUsageDescription`), Android `CAMERA`; blocks `RECORD_AUDIO`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`; Release strips `NSBonjourServices` & `NSLocalNetworkUsageDescription` (`plugins/with-edra-ios.cjs`) | iOS Camera & Photo Library (`NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`), Android `CAMERA`, `POST_NOTIFICATIONS`; blocks `RECORD_AUDIO`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `SYSTEM_ALERT_WINDOW`. **No plugin stripping `expo-dev-client` `NSBonjourServices`/`NSLocalNetworkUsageDescription` from Release `Info.plist`.** | N/A |
| **Push notifications** | **Not implemented** on `origin/main` | Implemented (`expo-notifications` `58.1.12`, APNs + FCM HTTP v1, Android channel `edra-student-default`). Requires deployment-only APNs `.p8` & `google-services.json` (`docs/notifications.md`, `docs/release.md`) | Worker cron `runStudentNotificationDispatch()` idle until APNs/FCM secrets are set (`web/docs/technical/deployment.md`) |
| **Payments / coupons** | None | **Coupon redemption** (`POST .../coupon-redemptions`) & 48-hour annual extension (`docs/lesson-access.md`); no IAP SDK | Academy-managed coupons & enrollments; no consumer checkout/IAP |
| **Privacy manifest & encryption** | **No `PrivacyInfo.xcprivacy`**; **no `ITSAppUsesNonExemptEncryption`** | **No `PrivacyInfo.xcprivacy`**; **no `ITSAppUsesNonExemptEncryption`** | HTTPS enforced in Release (`usesCleartextTraffic: false`, no ATS exceptions in Release) |
| **Analytics / crash / ads SDKs** | **None bundled** | **None bundled** (note: adding `google-services.json`/Firebase for FCM requires verifying manifest permissions such as `AD_ID`) | None declared for mobile |
| **Public legal & deep-link web files** | N/A | App supports `https://<trustedHost>/learn/notifications` & invite links | **No `/privacy`, `/terms`, `/support`, `/account-deletion` routes; no `/.well-known/apple-app-site-association` or `/.well-known/assetlinks.json`** |
| **CI coverage** | **Not in `.github/workflows/ci.yml`** | **Not in `.github/workflows/ci.yml`** | `web`, `e2e`, `ui`, `database`, `edge`, `attendance-e2e` run in `.github/workflows/ci.yml` |

---

## 2. Shared Policy, Legal & Infrastructure Checklist (Both Apps)

### 2.1 Legal Entities, Developer Accounts & Store Compliance
- [ ] **Apple Developer Program enrollment** (Owner/Legal): Decide Organization vs Individual account. Organization enrollment requires a legal entity and a 9-digit **D-U-N-S number** (recommended for a multi-academy education platform and required for clean team/app-transfer management and brand seller name).
- [ ] **Google Play Console enrollment** (Owner/Legal): Decide Organization vs Personal account.
  - **Organization accounts** require a **D-U-N-S number** whose legal name and address exactly match the Google payments profile, and are **exempt** from the personal-account closed-testing gate.
  - **Personal accounts** (created on or after Nov 13, 2023) must complete a **closed test with at least 12 opted-in testers continuously for 14 days** before Production access is unlocked.
- [ ] **EU Digital Services Act (DSA) Trader Status** (Owner/Legal): If distributing in any EU storefront on Apple App Store (or EU Google Play), declare and verify trader status (business address, phone, email, registration) in App Store Connect (**Business > Compliance**) and Google Play Console. Unverified accounts are blocked from EU distribution (`TRADER_STATUS_NOT_PROVIDED`).
- [ ] **Distribution territories & pricing** (Owner): Confirm launch countries (e.g., Egypt only vs MENA vs global) and free-to-download status.

### 2.2 Privacy Policy, Terms of Service & Support Pages
- [ ] **Public Privacy Policy URL** (Owner/Legal + Implementation): Mandatory for both Apple App Store and Google Play listings and recommended to link from in-app settings/auth screens. Must accurately cover both staff and student data (phone numbers, names, avatars, academic/attendance/exam records, written-work photos, parent phone numbers, push tokens, Bunny Stream video playback, WhatsApp verification, Supabase/Cloudflare processors, retention, and deletion). *Requires legal counsel review.*
- [ ] **Public Terms of Service / EULA** (Owner/Legal + Implementation): Publish hosted Terms (and confirm whether Apple's Standard EULA or a custom EULA applies). Must address academy-provided educational content, acceptable use, and account termination. *Requires legal counsel review.*
- [ ] **Public Support URL & Contact Channels** (Owner + Implementation): Required by Apple (Support URL) and Google Play (developer email, website, optional phone/address). Use owned domain addresses (e.g., `support@<domain>`, `privacy@<domain>`) with SPF/DKIM/DMARC configured and monitored.
- [ ] **Public Account Deletion Web Page** (Owner/Legal + Implementation): Required by Google Play for any app that allows account creation (definitely **Edra Student**; evaluate for **Edra Staff**). Must be publicly reachable via HTTPS, explain what data is deleted vs retained (and retention period), and provide a way to request deletion without needing the app installed.

### 2.3 Privacy Manifests (`PrivacyInfo.xcprivacy`), SDK Declarations & Export Compliance
- [ ] **iOS `PrivacyInfo.xcprivacy` for both apps** (Implementation): Neither app currently ships an app-level `PrivacyInfo.xcprivacy`. Audit both apps and all linked native modules/SDKs (`expo-*`, `react-native`, `@supabase/supabase-js` / Supabase Swift SDK, `react-native-webview`, ML Kit / Firebase) for Required Reason APIs (`NSPrivacyAccessedAPITypes`: e.g., `UserDefaults`, file timestamps, system boot time, disk space) and `NSPrivacyCollectedDataTypes` / `NSPrivacyTracking` (`false`). Missing or invalid manifests trigger automated App Store Connect rejections (`ITMS-91053`).
- [ ] **Third-party SDK privacy manifests & signatures** (Implementation): Verify every bundled iOS SDK on Apple's commonly used third-party SDK list includes its vendor privacy manifest and signature in the archived `.xcarchive` (generate Apple's Privacy Report in Xcode before upload).
- [ ] **Export Compliance (`ITSAppUsesNonExemptEncryption`)** (Owner/Legal + Implementation): Neither app sets `ITSAppUsesNonExemptEncryption` in `Info.plist`. If both apps use only standard exempt OS encryption (HTTPS/TLS, Keychain/Keystore, standard auth), set `ITSAppUsesNonExemptEncryption = false` (after confirming no custom/non-exempt cryptography in `expo-crypto` or native modules) to avoid manual compliance prompts on every build upload.
- [ ] **Minimum SDK / API / Page-Size compliance** (Implementation):
  - **Apple (effective April 28, 2026):** Archives must be built with **Xcode 26+** and the **iOS 26 SDK** (deployment target `17.0` remains valid).
  - **Google Play (effective August 31, 2026):** New apps and updates must target **Android 16 (API 36)** or higher. *(Confirmed: Expo SDK 58 defaults to `targetSdk 36`.)*
  - **Google Play 16 KB memory page size:** All native `.so` binaries in AABs targeting API 35+ must support **16 KB memory page sizes**. Verify both release AABs with Android Studio APK Analyzer / `zipalign` / Play Console pre-launch checks (especially `expo-camera` ML Kit, Hermes, Reanimated/Screens, `react-native-webview`).

### 2.4 Data Privacy Disclosures (App Privacy & Google Play Data Safety)
- [ ] **Apple App Privacy ("Nutrition Labels")** & **Google Play Data Safety Form** (Owner + Implementation): Complete per app and verify parity with actual network/SDK behavior:
  - Declare collected data categories accurately (e.g., Contact Info: phone number, name; User Content: profile photos, written-work photos, exam/assignment submissions, announcements/reactions; Identifiers: user ID, push device tokens).
  - Declare whether data is linked to user identity (yes for account data), whether it is used for tracking (`No` — no ATT/IDFA/ad SDKs), and whether data is encrypted in transit (`Yes` — HTTPS/TLS in Release).
  - Confirm **no accidental `AD_ID` permission** (`com.google.android.gms.permission.AD_ID`) is merged into Android manifests (especially when adding Firebase/`google-services.json` to `mobile/student`); explicitly block it if unused and declare "No advertising ID" in Play Console.

### 2.5 Content Rights & Intellectual Property
- [ ] **Academy-uploaded content rights** (Owner/Legal): Academies upload lessons, Bunny Stream videos, PDFs, banners, and announcements. Store review requires that you hold rights or legal authority to distribute all content in the app (Apple 5.2, Google Play IP policy). Include academy content-ownership warranties and a copyright/DMCA-style takedown contact in Terms/Support.
- [ ] **Bundled asset licenses** (Confirmed + Owner): Keep Hugeicons (`stroke-width: 1.5`) attribution, font licenses (`Poppins`, `Figtree` OFL), and finalized agency brand artwork rights (`docs/engineering/brand.md`) documented before release.

### 2.6 Backend, Domain, Deep Linking & CI/Release Readiness
- [ ] **Production Cloudflare Worker & canonical HTTPS domains** (Owner + Implementation): Bind final owned HTTPS origins (`EDRA_MARKETING_ORIGIN`, `EDRA_APP_ORIGIN`, `EDRA_LEARN_ORIGIN`, `EDRA_COOKIE_DOMAIN`), configure all Worker secrets (`wrangler secret put`), enable Worker Cron Triggers, and verify `npm run check:client-secrets` passes (`web/docs/technical/deployment.md`).
- [ ] **Production cloud Supabase & migrations** (Owner + Implementation): Apply verified migrations in order to the production Supabase project, deploy Edge Functions (`send-whatsapp-auth`, `student-onboarding`, `account-password`, `account-contact`) with their exact JWT flags, and verify RLS and cross-academy isolation.
- [ ] **Production WhatsApp & Bunny Stream** (Owner): Disable `WHATSAPP_DEVELOPMENT_MODE`, configure approved Meta production Authentication templates and live webhook, and provision a dedicated production Bunny Stream library with CDN token authentication enabled.
- [ ] **Universal Links & Android App Links** (Implementation): Host `/.well-known/apple-app-site-association` (with Apple Team ID + final bundle IDs) and `/.well-known/assetlinks.json` (with Play App Signing SHA-256 certificate fingerprints) on canonical HTTPS domains if `https://` links (such as student notification/invite URLs) are expected to open directly in the native apps.
- [ ] **Mobile CI & reproducible release workflow** (Implementation): `.github/workflows/ci.yml` currently runs zero mobile checks. Add CI jobs for both apps (`npm run check`, `prebuild:verify` / `export:verify`), plus a secure, credential-isolated release build workflow (local signed Xcode/Gradle or EAS Build) with explicit `ios.buildNumber` and `android.versionCode` bumping.
- [ ] **Crash reporting & analytics decision** (Owner): Currently neither app bundles crash reporting or analytics SDKs. Launching without them simplifies Privacy/Data Safety declarations (only Apple/Google built-in opt-in crash logs apply). If Sentry/Crashlytics/analytics is added before launch, update Privacy Policy, App Privacy labels, Data Safety, and iOS Privacy Manifests accordingly.

---

## 3. Staff App Matrix (`mobile/react-native/` — Instructor Companion)

| Area | Confirmed Repo Fact (`origin/main`) | External Requirement / Risk | Action Needed |
|---|---|---|---|
| **App identity & branding** | Name `"Edra RN"`, default ID `com.mostafamones.edra.rn`, upgrade ID `com.mostafamones.edra`, scheme `edra-rn`, `version: "0.1.0"`. | Store listing needs final product name (e.g., "Edra Staff" or "Edra Instructor") and permanent bundle/application IDs (cannot be changed after store publication). | **Owner decision + Implementation:** Finalize display name, permanent iOS bundle ID & Android package ID, and URL scheme; decide whether iOS uses `com.mostafamones.edra` (preserving Swift Keychain upgrade continuity with Team `39YK2DQP92`). |
| **Icons & Android config** | iOS uses `assets/Edra.icon`. Android has **no app icon, adaptive icon, or monochrome icon** configured in `app.config.ts`. | Google Play requires a 512×512 PNG store icon and crisp launcher/adaptive icons; Apple requires a 1024×1024 / Icon Composer app icon without transparency. | **Implementation:** Add finalized brand Android adaptive/legacy icons (mirroring `mobile/student`) and verify final iOS icon. |
| **Android release signing** | `npm run android:release` signs with the **debug keystore**; no Gradle release-signing plugin exists in `mobile/react-native/plugins/`. | Google Play rejects debug-signed AABs; requires Play App Signing with a private upload keystore. | **Implementation + Owner:** Add an upload-key Gradle signing plugin (matching `mobile/student/plugins/with-android-release-signing.cjs`), generate upload keystore privately, and enroll in Play App Signing. |
| **Auth & Sign in with Apple (4.8)** | Phone + password only (first-party Supabase Auth); no third-party/social login; no in-app account creation. | Apple Guideline 4.8 (Sign in with Apple) is **not** triggered when no third-party/social login is offered. | **Confirm:** Keep phone+password only, or add Sign in with Apple if third-party login is ever introduced. |
| **Account deletion** | Staff app has **no in-app account creation** and **no in-app account deletion** UI. | Apple 5.1.1(v) and Google Play Account Deletion apply to apps that support **account creation**. However, if reviewers notice staff accounts exist on web or ask how staff delete accounts, explain clearly in Review Notes (or expose in-app deletion/web link if staff self-signup is ever added). | **Owner/Legal + Review Notes:** Document in App Review Notes that staff accounts are academy-provisioned (no in-app signup). If staff self-registration is ever added, in-app + web account deletion becomes mandatory (respecting the academy-owner transfer rule). |
| **Permissions** | Camera (`NSCameraUsageDescription`: *"Edra uses the camera to scan student cards for attendance."*), Android `CAMERA`. Release plugin strips `NSBonjourServices` & `NSLocalNetworkUsageDescription`. | Purpose strings must clearly explain user benefit; no unused permissions. | **Verify:** Test Release `Info.plist` and merged `AndroidManifest.xml` to confirm zero extra permissions (`RECORD_AUDIO`, `AD_ID`, local network) leak into release artifacts. |
| **Push notifications** | Not implemented on `origin/main`. | Do not enable Push Notifications entitlement/capability until implemented, or Apple/Google review may flag unused capabilities. | **Confirm:** Keep push capability off for v1 unless staff push is explicitly added before launch. |
| **Age rating & audience** | Staff-only tool (Owners, Head Admins, Admins, Instructors). | Adult/business audience (Apple 4+ / Play IARC Everyone; Target Audience: **18+ / Not directed to children**). | **Owner:** Complete Apple Age Rating & Google Play IARC/Target Audience (18+ / adults only). |
| **Payments** | None. | No IAP / Play Billing trigger if app does not sell subscriptions or unlock paid features via in-app checkout. Explain B2B/academy-managed access in Review Notes (Apple 3.1.3(c)). | **Review Notes:** Clarify that Edra Staff is a companion for existing academy staff; no consumer purchases occur in the app. |
| **Accessibility & Localization** | Dynamic Type, VoiceOver, TalkBack, Arabic-Indic numerals in score inputs (`score.ts`); UI copy is English. | Verify VoiceOver/TalkBack, Dynamic Type, contrast on physical devices; declare `CFBundleLocalizations` matching actual shipped languages; optional Apple Accessibility Nutrition Labels. | **Implementation / QA:** Run physical-device accessibility pass (iOS & Android) and decide launch UI language(s) (English-only vs English + Arabic RTL). |
| **Review notes & test accounts** | Requires authenticated staff member + active academy + schedule/session + assignment + student QR code. | Apple (2.1) & Google Play (App Access) reject login-gated apps without working, non-expiring demo credentials and clear test steps. | **Owner + Implementation:** Provision a dedicated, non-expiring reviewer staff account (phone + password, no OTP gate on sign-in) in a seeded demo academy with an active schedule, live/startable session, markable assignment, and a printable/attached sample student QR code (plus a short review video showing QR scanning if hardware scanning cannot be reproduced easily). |

---

## 4. Student App Matrix (`mobile/student/` — Edra Student)

| Area | Confirmed Repo Fact (`origin/main`) | External Requirement / Risk | Action Needed |
|---|---|---|---|
| **App identity & branding** | Name `"Edra Student"`, ID `com.mostafamones.edra.student`, scheme `edra-student`, `version: "0.1.0"`, iOS + Android adaptive/monochrome/notification icons ready. | Confirm whether `com.mostafamones.edra.student` is final or should move to an organization reverse-DNS domain (e.g., `com.edra...`) **before first store upload**. | **Owner decision:** Lock permanent bundle/application ID and finalized brand icon/name before creating App Store Connect & Play Console app records. |
| **Account creation & deletion** | **In-app account creation** (WhatsApp inbound verification + 6-digit code fallback) AND **in-app account deletion** (`SecurityScreen.tsx` -> `POST /api/v1/student/account/deletion`). | **Mandatory:** Apple 5.1.1(v) (in-app deletion) + Google Play User Data Policy (in-app deletion **AND** public web deletion URL in Data Safety form). | **Implementation:** Keep in-app deletion working end-to-end; build & publish the **public web account-deletion page** and link it in Google Play Console Data Safety. Verify deleted data vs retained academic records matches Privacy Policy. |
| **Minors, Age Rating & Families Policy (HIGH RISK)** | Student setup offers **Preparatory** (First–Third, typically ages **12–15** in Egypt) and **Secondary** (First–Third, ages **15–18**), plus mandatory **parent phone verification** (`docs/setup.md`). | **Critical review & legal gate:** Preparatory includes users **under 13**. On Google Play, targeting children under 13 triggers the **Families Policy** (strict SDK/API/data/sign-in rules and Families review). On Apple, apps directed to children trigger **Guideline 5.1.4** (Kids Category / parental gate / strict data & external-link limits, including `wa.me` external links!). | **Owner + Legal Counsel (Blocking Decision):** Determine the exact permitted minimum age and store target audience (e.g., 13+ vs under-13 with verified parental consent & full Families Policy / Guideline 5.1.4 compliance). Do **not** misdeclare Target Audience to bypass Families Policy — Google Play suspends apps for target-audience misrepresentation. |
| **Coupon redemption & Payments (HIGH RISK)** | `LessonAccess` lets students redeem a **coupon code** (`POST .../coupon-redemptions`) to unlock locked/expired lesson videos (`docs/lesson-access.md`). No Apple IAP or Google Play Billing SDK. | **Critical review gate:** Apple **3.1.1** prohibits unlocking digital content via external codes/vouchers unless an exception under **3.1.3** applies (e.g., **3.1.3(c) Enterprise/Educational Institution** or **3.1.3(b) Multiplatform** — note 3.1.3(b) requires either offering IAP too or acting as a companion without selling consumer codes inside the app). Google Play **Payments Policy** likewise scrutinizes digital-content access codes. | **Owner + Legal Counsel + Review Notes:** Confirm the exact commercial model (are coupons free academy-issued institutional access codes, or paid retail vouchers sold to students?). Prepare explicit App Review / Play Review explanation citing institutional academy enrollment (or adjust UX/IAP strategy if retail digital sales apply). Never link to external payment checkout inside the app without applicable store entitlement/compliance. |
| **Permissions & Android Photo Picker** | `expo-camera` (QR invitations + written work), `expo-image-picker` (written work + avatar crop), `POST_NOTIFICATIONS` (Android 13+). Blocks `READ/WRITE_EXTERNAL_STORAGE`, `RECORD_AUDIO`, `SYSTEM_ALERT_WINDOW`. | **Google Play Photo & Video Permissions Policy:** One-time photo attachment (avatar, written work) **must** use Android Photo Picker and must **not** declare `READ_MEDIA_IMAGES` / `READ_MEDIA_VIDEO`. Also verify `expo-dev-client` does not leave `NSBonjourServices` / `NSLocalNetworkUsageDescription` in iOS Release `Info.plist`. | **Implementation:** Audit merged Release `AndroidManifest.xml` to confirm `READ_MEDIA_IMAGES` / `READ_MEDIA_VIDEO` / `AD_ID` are absent (block if merged by any dependency). Add an iOS config plugin (like staff's `with-edra-ios.cjs`) to strip `NSBonjourServices` and `NSLocalNetworkUsageDescription` from Release `Info.plist`. |
| **Push notifications (APNs & FCM)** | `expo-notifications` `58.1.12` wired; APNs `.p8` and `google-services.json` + FCMv1 service account are deployment-only (`docs/release.md`). | Apple requires `aps-environment=production` in App Store distribution profile and `STUDENT_PUSH_APNS_ENV=production` on the Worker (mismatch causes `BadDeviceToken` deletion!). Android requires `google-services.json` at prebuild time + FCMv1 Worker secrets. | **Owner + Implementation:** Provision Apple APNs `.p8` key, Firebase Android app (`google-services.json`), and FCMv1 service account; set Cloudflare Worker secrets; test physical iOS (TestFlight/production APNs) and Android (release AAB/FCM) push delivery and tap routing. |
| **WhatsApp verification & Review access** | Signup and parent setup open `https://wa.me/...` click-to-chat links (with 6-digit SMS/WhatsApp code fallback). | Apple reviewers test on devices **without WhatsApp installed** and without Egyptian phone numbers. Sign-in with an existing pre-verified phone+password works without WhatsApp, but reviewers may also test signup or parent setup. | **Review Notes + Demo Accounts:** Provide a pre-verified, non-expiring demo student account (phone + password) already enrolled in a demo academy (with lessons, video playback, assignment, exam, attendance, results, announcements, and a test coupon code), and clearly explain the WhatsApp verification flow for new accounts. |
| **WebView & external links** | Bundles `react-native-webview` `14.0.1` (document reader / exam / content) and opens `https://wa.me/` links. | Reviewers check that WebViews only load trusted first-party/authorized content and do not open external checkout or unmoderated web browsing (especially if minors use the app). | **QA + Review Notes:** Verify all WebView and `Linking.openURL` destinations are strictly allowlisted and work cleanly under HTTPS. |
| **Accessibility & Localization** | Dynamic Type, VoiceOver/TalkBack live regions, 44 pt tap targets, true-black dark mode, Cairo timezone, Arabic-Indic phone digits; UI copy is English (`docs/setup.md`, `docs/authentication.md`). | Physical-device verification of VoiceOver, TalkBack, Dynamic Type, keyboard avoidance, and RTL/Arabic text rendering is still pending (`docs/setup.md`, `docs/lesson-access.md`). | **QA + Owner:** Complete physical-device accessibility pass; decide English-only vs English + Arabic UI localization; optionally fill Apple Accessibility Nutrition Labels. |

---

## 5. Store Listing Assets & Metadata Checklist (Per App)

| Asset / Metadata | Apple App Store Connect | Google Play Console |
|---|---|---|
| **App Name / Title** | Up to 30 chars (must be distinct across Staff & Student apps) | Up to 30 chars |
| **Subtitle / Short Description** | Subtitle up to 30 chars | Short description up to 80 chars |
| **Full Description** | Up to 4,000 chars (accurate to shipped features; no "beta"/"test" copy) | Up to 4,000 chars |
| **Keywords / Tags** | Keywords up to 100 chars (comma-separated) | Up to 5 Play Store tags + category (Education) |
| **App Icon** | Bundled in archive (1024×1024 / Xcode 26 Icon Composer, no alpha) | 512×512 px 32-bit PNG (up to 1 MB) |
| **Feature Graphic** | N/A | **Required:** 1024×500 px JPEG or 24-bit PNG (no alpha) |
| **Screenshots** | 1–10 per localization, JPEG/PNG (no alpha), covering supported iPhone display sizes (`supportsTablet: false` -> iPad screenshots not required unless tablet support is enabled) | Min 2 (recommended ≥4 at ≥1080 px), max 8 phone screenshots, JPEG or 24-bit PNG (no alpha) |
| **Preview Video** | Optional (15–30 s App Preview per device class) | Optional (public or unlisted YouTube URL, ads off, not age-restricted) |
| **URLs** | Privacy Policy URL (required), Support URL (required), Marketing URL (optional) | Privacy Policy URL (required), Account Deletion URL (required for Student), Website & Support email (required) |
| **Review Materials** | App Review Contact info, Sign-in demo credentials, Review Notes, optional demo video attachment (helpful for QR scanning & WhatsApp flow) | **App Access** instructions + non-expiring demo credentials (no OTP gate), IARC questionnaire, Data Safety form, Target Audience & Content |

---

## 6. Open Owner & Legal Decisions (Must Settle Before Submission)

1. **Developer legal entity & account type:** Individual vs Organization (D-U-N-S) for Apple Developer Program and Google Play Console; EU DSA trader status if launching in the EU.
2. **Permanent App Identifiers & Store Names:** Confirm final display names and reverse-DNS IDs for both apps (e.g., keep `com.mostafamones.edra` / `com.mostafamones.edra.student` vs migrate to an organization domain before first publication).
3. **Under-13 / Preparatory students legal & store posture (Blocking):** With legal counsel, decide minimum permitted age, verifiable parental consent model, and whether **Edra Student** declares an under-13 audience (triggering Google Play Families Policy & Apple Guideline 5.1.4) or restricts registration to 13+.
4. **Coupon & academy access commercial model (Blocking):** With legal counsel, confirm how academy coupons are distributed/sold and verify compliance with Apple Guidelines 3.1.1 / 3.1.3 and Google Play Payments Policy.
5. **Privacy Policy, Terms of Service, & Data Retention:** Engage legal counsel to draft/approve hosted Privacy Policy, Terms of Service, copyright/takedown process, and exact account-deletion retention rules (including academy-owner transfer requirement and student historical academic records).
6. **Launch territories & UI languages:** Egypt-only vs regional/global launch; English-only vs English + Arabic (RTL) for v1.
7. **Brand identity finalization:** Lock agency brand deliverables (`docs/engineering/brand.md`) for icons, splash/hero assets, and store graphics.
8. **Crash reporting / analytics:** Decide whether v1 launches with zero third-party telemetry SDKs (current repo state) or adds crash reporting prior to launch.

---

## 7. Prioritized Implementation Tasks (Pre-Submission Engineering)

1. **Web legal & compliance routes (`web/`):** Add canonical public pages for `/privacy`, `/terms`, `/support`, and `/account-deletion` (once copy is owner/counsel-approved), plus `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` if Universal/App Links are enabled.
2. **iOS Privacy Manifests & Export Compliance (both mobile apps):** Add valid `PrivacyInfo.xcprivacy` files, audit all linked SDK manifests via Xcode Privacy Report, and set `ITSAppUsesNonExemptEncryption` in `app.config.ts` / `Info.plist`.
3. **Staff app release config (`mobile/react-native/`):** Finalize display name, bundle/package ID, scheme, Android adaptive/legacy icons, and add an Android upload-key release signing plugin matching `mobile/student`.
4. **Student app Release plist & Android manifest hardening (`mobile/student/`):** Strip `expo-dev-client` `NSBonjourServices` / `NSLocalNetworkUsageDescription` from Release `Info.plist`; verify merged Release `AndroidManifest.xml` excludes `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, and `AD_ID` (especially with `google-services.json` present).
5. **Version numbering & 16 KB / Xcode 26 verification (both apps):** Set explicit `ios.buildNumber` and `android.versionCode`, build signed Release `.xcarchive` (Xcode 26+ / iOS 26 SDK) and `.aab` (`targetSdk 36`, verify 16 KB page-size alignment for all native libraries).
6. **Production backend cutover (`web/` + Supabase + Cloudflare + Meta + Bunny):** Deploy production Worker with canonical HTTPS origins, apply production migrations, configure APNs `.p8` / FCMv1 / WhatsApp / Bunny secrets, run `npm run check:client-secrets`, and verify live flows on physical devices.
7. **Mobile CI workflow (`.github/workflows/`):** Add CI checks for `mobile/react-native` and `mobile/student` (`npm run check`, `prebuild:verify`, `export:verify`).
8. **Reviewer demo environment & QA:** Provision dedicated non-expiring demo staff and student accounts in a controlled demo academy, run physical-device accessibility/camera/push/deletion QA on iOS & Android, and capture final store screenshots/feature graphics.

---

## 8. Evidence & Authoritative Sources

### Repository Evidence (`origin/main` @ `cd3e1f40`)
- `mobile/react-native/app.config.ts`, `mobile/react-native/package.json`, `mobile/react-native/README.md`, `mobile/react-native/plugins/with-edra-ios.cjs`
- `mobile/student/app.config.ts`, `mobile/student/package.json`, `mobile/student/src/appIdentity.ts`, `mobile/student/plugins/with-android-release-signing.cjs`, `mobile/student/scripts/verify-prebuild.mjs`
- `mobile/student/docs/release.md`, `mobile/student/docs/authentication.md`, `mobile/student/docs/setup.md`, `mobile/student/docs/profile-and-settings.md`, `mobile/student/docs/notifications.md`, `mobile/student/docs/lesson-access.md`
- `mobile/docs/engineering.md`, `mobile/docs/product/goals.md`, `docs/engineering/brand.md`
- `web/docs/technical/deployment.md`, `web/docs/technical/routing.md`, `web/src/modules/account/actions.server.ts`, `.github/workflows/ci.yml`

### Authoritative Apple App Store Sources
- [App Store Review Guidelines (incl. 2.1, 3.1.1, 3.1.3, 4.8, 5.1.1(v), 5.1.4, 5.2)](https://developer.apple.com/app-store/review/guidelines/)
- [Offering Account Deletion in Your App](https://developer.apple.com/support/offering-account-deletion-in-your-app/)
- [Privacy Manifest Files & Required Reason APIs](https://developer.apple.com/documentation/bundleresources/privacy-manifest-files)
- [App Privacy Details on the App Store](https://developer.apple.com/app-store/app-privacy-details/)
- [Upcoming Requirements (Xcode 26 / iOS 26 SDK — April 28, 2026)](https://developer.apple.com/news/upcoming-requirements/)
- [Complying with Encryption Export Regulations (`ITSAppUsesNonExemptEncryption`)](https://developer.apple.com/documentation/security/complying-with-encryption-export-regulations)
- [Manage European Union Digital Services Act (DSA) Trader Information](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-information/)
- [Screenshot Specifications (App Store Connect)](https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications/)
- [Accessibility Nutrition Labels](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/overview-of-accessibility-nutrition-labels/)

### Authoritative Google Play Sources
- [Google Play Developer Policy Center](https://play.google/developer-content-policy/)
- [Target API Level Requirements (API 36 — August 31, 2026)](https://developer.android.com/google/play/requirements/target-sdk)
- [Support 16 KB Page Sizes](https://developer.android.com/guide/practices/page-sizes)
- [Understanding Google Play's App Account Deletion Requirements](https://support.google.com/googleplay/android-developer/answer/13327111)
- [Provide Information for Google Play's Data Safety Section](https://support.google.com/googleplay/android-developer/answer/10787469)
- [Testing Requirements for New Personal Developer Accounts (12 Testers / 14 Days)](https://support.google.com/googleplay/android-developer/answer/14151465)
- [Verifying Your Play Console Developer Account (Organization & D-U-N-S)](https://support.google.com/googleplay/android-developer/answer/13628312)
- [Target Audience and Content / Families Policy](https://support.google.com/googleplay/android-developer/answer/9893335)
- [Photo and Video Permissions Policy (Android Photo Picker)](https://support.google.com/googleplay/android-developer/answer/14115180)
- [Google Play Payments Policy](https://support.google.com/googleplay/android-developer/answer/9858738)
- [Preview Assets & Store Listing Specifications](https://support.google.com/googleplay/android-developer/answer/9866151)
- [Content Ratings (IARC) & App Access Instructions](https://support.google.com/googleplay/android-developer/answer/9859655)

---

## 9. Scope & Verification Limitations

- **Branch baseline:** All repository facts reflect `origin/main` at `cd3e1f40`, not unmerged feature branches (such as `feat/mobile-overhaul`). Recheck changed files (e.g., `mobile/staff/` rename, added features, or new native modules) once merged to `main`.
- **No build/runtime execution:** This research pass did not run Xcode archives, Gradle AAB builds, physical-device tests, or cloud deployments; signed release artifacts, 16 KB `.so` alignment, merged manifest permissions with `google-services.json`, and live APNs/FCM delivery remain unverified until built.
- **Policy volatility:** Apple and Google update store policies and SDK deadlines periodically; re-verify active deadlines in App Store Connect and Google Play Console immediately prior to submission.
- **Legal boundaries:** Store-policy summaries and regional privacy/minors/payments flags are informational only and must be reviewed by qualified legal counsel before publishing legal policies or submitting to app stores.
