import { DarkTheme, DefaultTheme, NavigationContainer } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { EdraApp } from "./app/EdraApp";
import { useBrandFonts } from "./design/fonts";
import { useTheme } from "./design/theme";
import { appChrome, featureChrome } from "./navigation";
import { appServices } from "./platform/services";
import { restoreAppearance } from "./platform/services/appearance";

restoreAppearance();

export default function App() {
  const theme = useTheme();
  // Bundled brand fonts load once at launch (local assets, normally a few milliseconds); after a short timeout
  // the app renders with the system font rather than waiting.
  const fonts = useBrandFonts();
  if (!fonts) return null;

  const baseTheme = theme.dark ? DarkTheme : DefaultTheme;
  const navigationTheme = Platform.OS === "ios"
    ? baseTheme
    : {
        ...baseTheme,
        colors: {
          ...baseTheme.colors,
          primary: theme.accentText,
          background: theme.canvas,
          card: theme.canvas,
          text: theme.text,
          border: theme.border,
          notification: theme.danger,
        },
      };

  return (
    <SafeAreaProvider>
      <StatusBar style={theme.dark ? "light" : "dark"} />
      <NavigationContainer theme={navigationTheme}>
        <EdraApp
          chrome={appChrome}
          sessions={featureChrome.sessions}
          assessments={featureChrome.assessments}
          services={appServices}
        />
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
