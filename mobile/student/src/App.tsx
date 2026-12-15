import { useState } from "react";
import { StatusBar } from "expo-status-bar";
import { StyleSheet, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import { Button, SPACING, Text, ThemeProvider, useTheme } from "./design/index.ts";
import { ComponentGallery } from "./dev/ComponentGallery.tsx";
import { resolveRootMode } from "./rootMode.ts";

function BootstrapScreen({ onOpenGallery }: { onOpenGallery?: () => void }) {
  const { colors, scheme } = useTheme();

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Text variant="display" style={styles.title}>
        Edra Student
      </Text>
      {onOpenGallery ? (
        <View style={styles.devAction}>
          <Button label="Open component gallery" variant="secondary" size="sm" onPress={onOpenGallery} />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function StudentRoot() {
  const { scheme } = useTheme();
  const [previewBootstrap, setPreviewBootstrap] = useState(false);
  const mode = resolveRootMode(__DEV__, previewBootstrap);

  if (mode === "gallery") {
    return (
      <>
        <StatusBar style={scheme === "dark" ? "light" : "dark"} />
        <ComponentGallery onPreviewBootstrap={() => setPreviewBootstrap(true)} />
      </>
    );
  }

  return (
    <BootstrapScreen
      onOpenGallery={__DEV__ ? () => setPreviewBootstrap(false) : undefined}
    />
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <StudentRoot />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", padding: SPACING.xl },
  title: { textAlign: "center" },
  devAction: { marginTop: SPACING.lg },
});
