import { useLayoutEffect, useState } from "react";
import { ScrollView, StyleSheet } from "react-native";

import { AccountScope } from "../core/scope.ts";
import { Hairline, ListRow, SPACING, useTheme } from "../design/index.ts";
import { SignedInScreen } from "../features/auth/SignedInScreen.tsx";
import { SetupHost } from "../features/setup/SetupHost.tsx";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { AppearanceToggle } from "./DevRegistration.tsx";
import { PreviewSetupService } from "./previewSetup.ts";
import { PREVIEW_SETUP, type PreviewSetupScenario } from "./samples.ts";

/** Development-only list of setup starting states. */
export function DevSetupScenarios({ navigation }: RootScreenProps<"DevSetupScenarios">) {
  const { colors } = useTheme();
  const entries = Object.entries(PREVIEW_SETUP.scenarios) as [PreviewSetupScenario, string][];
  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
      <Hairline />
      {entries.map(([scenario, label], index) => (
        <ListRow
          key={scenario}
          title={label}
          leadingIcon={index < 4 ? "user-circle" : "school-01"}
          showChevron
          showDivider={index < entries.length - 1}
          onPress={() => navigation.navigate("DevSetup", { scenario })}
        />
      ))}
    </ScrollView>
  );
}

/**
 * The production setup screens over a deterministic preview service and a preview account scope. Nothing
 * reaches a backend, the session or the pending invitation. Sign out returns to the list.
 */
export function DevSetup({ navigation, route }: RootScreenProps<"DevSetup">) {
  useLayoutEffect(() => navigation.setOptions({ headerShown: false }), [navigation]);
  const [preview] = useState(() => ({
    service: new PreviewSetupService(route.params.scenario),
    scope: new AccountScope("preview-student"),
  }));
  const leave = () => {
    preview.scope.end();
    navigation.goBack();
  };
  return (
    <SetupHost
      service={preview.service}
      scope={preview.scope}
      share={preview.service.share}
      onSignOut={leave}
      complete={() => <SignedInScreen onSignOut={leave} footer={<AppearanceToggle />} />}
      footer={<AppearanceToggle />}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: SPACING.md, paddingBottom: SPACING.xxl },
});
