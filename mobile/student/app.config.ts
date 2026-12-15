import type { ExpoConfig } from "expo/config";

import { assertEnvironment } from "./src/environment.ts";

// Edra Student identity. Independent of the instructor companion (`com.mostafamones.edra.rn`).
export const STUDENT_APP_ID = "com.mostafamones.edra.student";
export const STUDENT_SCHEME = "edra-student";

// Stops config resolution (prebuild, run, export, start) on partial or unsafe public values.
assertEnvironment(process.env);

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
  ],
};

export default config;
