import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button, InlineFeedback, LoadingState, SPACING, Text, useTheme } from "../design/index.ts";
import { useModel, useServices } from "../services.tsx";

/**
 * Session status for the production root (`RootScreen`): unconfigured builds show only the title;
 * configured builds report restoration, a restore failure with retry, and an account being signed out.
 */
export function BootstrapScreen({ onOpenDeveloperHub }: { onOpenDeveloperHub?: () => void }) {
  const { colors } = useTheme();
  const { session, configuration } = useServices();
  const { state } = useModel(session);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <Text variant="display" style={styles.title}>
        Edra Student
      </Text>
      <View style={styles.status}>
        {configuration.status === "invalid" ? (
          <InlineFeedback tone="danger" title="This build's configuration is invalid." />
        ) : state === "restoring" ? (
          <LoadingState label="Checking your session" />
        ) : state === "ending" ? (
          <LoadingState label="Signing out" />
        ) : state === "restoreFailed" ? (
          <InlineFeedback
            tone="warning"
            title="Couldn't reach Edra."
            actionLabel="Try again"
            onAction={() => void session.retryRestore()}
          />
        ) : null}
      </View>
      {onOpenDeveloperHub ? (
        <Button label="Developer menu" variant="secondary" size="sm" onPress={onOpenDeveloperHub} />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", padding: SPACING.xl, gap: SPACING.lg },
  title: { textAlign: "center" },
  status: { alignSelf: "stretch", alignItems: "center" },
});
