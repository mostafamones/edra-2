import { Platform, PlatformColor } from "react-native";
import { useTheme } from "../design/theme";

// iOS semantic system colors (light/dark handled natively); shared semantic design tokens on Android.
const ios = {
  label: PlatformColor("label"),
  secondaryLabel: PlatformColor("secondaryLabel"),
  fill: PlatformColor("secondarySystemFill"),
  separator: PlatformColor("separator"),
  accent: PlatformColor("systemBlue"),
};

export function useChromeColors() {
  const theme = useTheme();
  if (Platform.OS === "ios") return ios;
  return {
    label: theme.text,
    secondaryLabel: theme.muted,
    fill: theme.fill,
    separator: theme.border,
    accent: theme.accentText,
  };
}
