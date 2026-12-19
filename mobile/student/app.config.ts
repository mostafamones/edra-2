import type { ExpoConfig } from "expo/config";

import { STUDENT_APP_ID, STUDENT_SCHEME } from "./src/appIdentity.ts";
import { assertEnvironment } from "./src/environment.ts";

export { STUDENT_APP_ID, STUDENT_SCHEME };

// Stops config resolution (prebuild, run, export, start) on partial or unsafe public values.
assertEnvironment(process.env);

const cameraPermission = "Allow Edra Student to scan academy invitation QR codes and photograph written work.";

const config: ExpoConfig = {
  name: "Edra Student",
  slug: "edra-student",
  scheme: STUDENT_SCHEME,
  version: "0.1.0",
  orientation: "portrait",
  ios: {
    userInterfaceStyle: "automatic",
    bundleIdentifier: STUDENT_APP_ID,
    supportsTablet: false,
  },
  android: {
    package: STUDENT_APP_ID,
    // Required on Android 13+ (API 33+) for the Settings notification prompt to be presented.
    permissions: ["android.permission.POST_NOTIFICATIONS"],
    blockedPermissions: [
      "android.permission.RECORD_AUDIO",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.SYSTEM_ALERT_WINDOW",
    ],
  },
  plugins: [
    ["expo-build-properties", { ios: { deploymentTarget: "17.0" }, android: { usesCleartextTraffic: false } }],
    [
      "expo-font",
      {
        fonts: [
          "./assets/fonts/Poppins_500Medium.ttf",
          "./assets/fonts/Poppins_600SemiBold.ttf",
          "./assets/fonts/Poppins_700Bold.ttf",
          "./assets/fonts/Figtree_400Regular.ttf",
          "./assets/fonts/Figtree_500Medium.ttf",
          "./assets/fonts/Figtree_600SemiBold.ttf",
          "./assets/fonts/Figtree_700Bold.ttf",
        ],
      },
    ],
    "expo-dev-client",
    // Keychain/Keystore credentials. Android Auto Backup excludes SecureStore data (its Keystore key
    // can't be restored on another device); no Face ID prompt is used.
    ["expo-secure-store", { faceIDPermission: false, configureAndroidBackup: true }],
    [
      "expo-image-picker",
      {
        cameraPermission,
        photosPermission: "Allow Edra Student to attach selected photos of written work.",
        microphonePermission: false,
      },
    ],
    [
      "expo-camera",
      {
        cameraPermission,
        microphonePermission: false,
        recordAudioAndroid: false,
        barcodeScannerEnabled: true,
      },
    ],
    // Lesson videos play only in the visible player: no background audio mode or Picture in Picture.
    ["expo-video", { supportsBackgroundPlayback: false, supportsPictureInPicture: false }],
    [
      "expo-notifications",
      {
        defaultChannel: "edra-student-default",
        enableRemoteNotifications: true,
        enableBackgroundRemoteNotifications: false,
      },
    ],
  ],
};

export default config;
