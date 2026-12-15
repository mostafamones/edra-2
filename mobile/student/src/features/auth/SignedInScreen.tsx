import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button, SPACING, Text, useTheme } from "../../design/index.ts";

/**
 * Temporary Home placeholder for an account with a connected academy (or without bound services): confirms
 * the account and offers sign-out. Phase 3 Home replaces it; it holds no account data.
 */
export function SignedInScreen({ onSignOut, footer }: { onSignOut: () => void; footer?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.body}>
        <Text variant="display" style={styles.center}>
          You're signed in
        </Text>
        <Button label="Sign out" variant="outline" onPress={onSignOut} style={styles.action} />
      </View>
      {footer}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", padding: SPACING.xl, gap: SPACING.lg },
  body: { alignItems: "center", gap: SPACING.xl },
  center: { textAlign: "center" },
  action: { alignSelf: "center" },
});
