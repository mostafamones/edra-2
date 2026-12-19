import type { ExpoConfig } from "expo/config";

const appId = "com.mostafamones.edra";
const signingTeam = process.env.EDRA_APPLE_TEAM_ID || undefined;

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
    blockedPermissions: [
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
    ],
  },
  plugins: [
    ["expo-build-properties", { ios: { deploymentTarget: "17.0" }, android: { usesCleartextTraffic: false } }],
    "expo-dev-client",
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
    "./plugins/with-edra-ios.cjs",
  ],
};

export default config;
