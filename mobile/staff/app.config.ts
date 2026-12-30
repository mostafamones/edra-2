import type { ExpoConfig } from "expo/config";

const appId = "com.mostafamones.edra";
const signingTeam = process.env.EDRA_APPLE_TEAM_ID || undefined;
// The iPhone icon's background (assets/Edra.icon), shared by the Android launcher and notification icons.
const BRAND_GREEN = "#258960";

const config: ExpoConfig = {
  name: "Edra",
  slug: "edra-instructor",
  scheme: "edra",
  version: "0.1.0",
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  ios: {
    icon: "./assets/Edra.icon",
    userInterfaceStyle: "automatic",
    bundleIdentifier: appId,
    supportsTablet: false,
    appleTeamId: signingTeam,
    infoPlist: {
      EdraSupabaseURL: process.env.EXPO_PUBLIC_EDRA_SUPABASE_URL ?? "",
      EdraSupabasePublishableKey: process.env.EXPO_PUBLIC_EDRA_SUPABASE_PUBLISHABLE_KEY ?? "",
      EdraAPIOrigin: process.env.EXPO_PUBLIC_EDRA_API_ORIGIN ?? "",
    },
  },
  android: {
    package: appId,
    userInterfaceStyle: "automatic",
    // Rendered from the iPhone icon's mark by `npm run sync:android-icons` (assets/android/README.md).
    icon: "./assets/android/icon.png",
    adaptiveIcon: {
      foregroundImage: "./assets/android/adaptive-foreground.png",
      monochromeImage: "./assets/android/adaptive-monochrome.png",
      backgroundColor: BRAND_GREEN,
    },
    // Firebase config for FCM device tokens: deployment-only, supplied as a path at build time. Without it Android
    // builds run normally but register no push device.
    ...(process.env.EDRA_STAFF_GOOGLE_SERVICES_FILE?.trim() ? { googleServicesFile: process.env.EDRA_STAFF_GOOGLE_SERVICES_FILE.trim() } : {}),
    // Android 13+ shows the notification prompt only when this is declared.
    permissions: ["android.permission.POST_NOTIFICATIONS"],
    blockedPermissions: [
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
    ],
  },
  plugins: [
    ["expo-build-properties", { ios: { deploymentTarget: "17.0" }, android: { usesCleartextTraffic: false } }],
    "expo-dev-client",
    // The native launch screen hands off to the JS LaunchScreen: same canvas, same centered wordmark at the same width.
    ["expo-splash-screen", {
      backgroundColor: "#FFFFFF",
      image: "./assets/splash/edra-light.png",
      imageWidth: 132,
      resizeMode: "contain",
      dark: { backgroundColor: "#000000", image: "./assets/splash/edra-dark.png" },
    }],
    ["expo-camera", {
      cameraPermission: "Edra uses the camera to scan student cards for attendance.",
      // The iOS microphone string is shared with voice notes (`false` would delete it and recording would crash);
      // the scanner itself never records (no RECORD_AUDIO from this plugin).
      microphonePermission: "Edra records voice notes you send in conversations.",
      recordAudioAndroid: false,
    }],
    ["expo-secure-store", { faceIDPermission: false }],
    // Concern messages: voice notes and chosen photos/files only (no camera capture through the picker).
    ["expo-audio", { microphonePermission: "Edra records voice notes you send in conversations.", enableBackgroundPlayback: false }],
    // The picker opens the library only; `false` here would block CAMERA and RECORD_AUDIO app-wide, so the strings match
    // the scanner and voice-note purposes instead.
    ["expo-image-picker", {
      photosPermission: "Edra attaches photos you choose to conversation messages.",
      cameraPermission: "Edra uses the camera to scan student cards for attendance.",
      microphonePermission: "Edra records voice notes you send in conversations.",
    }],
    // Concern pushes (messages, mentions, being added). Permission is asked only from Settings > Notifications.
    ["expo-notifications", {
      defaultChannel: "edra-staff-default",
      icon: "./assets/android/notification-icon.png",
      color: BRAND_GREEN,
      enableRemoteNotifications: true,
      enableBackgroundRemoteNotifications: false,
    }],
    "./plugins/with-edra-ios.cjs",
  ],
};

export default config;
