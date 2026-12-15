import { StatusBar } from "expo-status-bar";
import { StyleSheet, Text, useColorScheme } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import { appearance } from "./appearance.ts";

export default function App() {
  const colors = appearance(useColorScheme());

  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
          Edra Student
        </Text>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  // Scales with Dynamic Type / Android font size; no fixed line height that would clip large text.
  title: { fontSize: 28, fontWeight: "600", textAlign: "center" },
});
