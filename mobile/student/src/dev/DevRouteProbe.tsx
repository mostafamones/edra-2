import { ScrollView, StyleSheet, View } from "react-native";

import { Button, LAYOUT, SPACING, Text, useTheme } from "../design/index.ts";
import { nextProbe } from "../navigation/routes.ts";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";

/** Development push/pop probe for native stack transitions, back gestures and Android back. */
export function DevRouteProbe({ navigation, route }: RootScreenProps<"DevRouteProbe">) {
  const { colors } = useTheme();
  const next = nextProbe(route.params.depth);

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <Text variant="title">Depth {route.params.depth}</Text>
      <View style={styles.actions}>
        {next?.name === "DevRouteProbe" ? (
          <Button label="Push another" onPress={() => navigation.push("DevRouteProbe", next.params)} />
        ) : null}
        <Button label="Back to developer menu" variant="secondary" onPress={() => navigation.popTo("DevHub")} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: LAYOUT.screenInset, gap: SPACING.lg },
  actions: { gap: SPACING.sm },
});
