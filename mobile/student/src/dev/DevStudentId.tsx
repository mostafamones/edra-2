import { useEffect, useLayoutEffect, useState } from "react";
import { ScrollView, StyleSheet } from "react-native";

import { AccountScope } from "../core/scope.ts";
import { Hairline, ListRow, SPACING, useTheme } from "../design/index.ts";
import { StudentIdHost } from "../features/id/StudentIdScreen.tsx";
import { ID_MESSAGES } from "../features/id/messages.ts";
import { shouldCloseId } from "../features/id/routeGuard.ts";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { AppearanceToggle } from "./DevRegistration.tsx";
import { PREVIEW_ACADEMIES } from "./previewJoin.ts";
import { PreviewStudentIdsService } from "./previewId.ts";
import { PREVIEW_ID, type PreviewIdScenario } from "./samples.ts";

/** Development-only list of student ID scenarios. Two-academy scenarios open on the second academy. */
export function DevStudentIdScenarios({ navigation }: RootScreenProps<"DevStudentIdScenarios">) {
  const { colors } = useTheme();
  const entries = Object.entries(PREVIEW_ID.scenarios) as [PreviewIdScenario, string][];
  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
      <Hairline />
      {entries.map(([scenario, label], index) => (
        <ListRow
          key={scenario}
          title={label}
          leadingIcon="qr-code"
          showChevron
          showDivider={index < entries.length - 1}
          onPress={() => navigation.navigate("DevStudentId", { scenario, academyId: scenario === "idMany" ? PREVIEW_ACADEMIES.other.id : null })}
        />
      ))}
      <Hairline />
    </ScrollView>
  );
}

/**
 * The production ID screen over a deterministic preview service and a preview account scope. Like the
 * production route, it closes when that account ends.
 */
export function DevStudentId({ navigation, route }: RootScreenProps<"DevStudentId">) {
  const { scenario, academyId = null } = route.params;
  useLayoutEffect(() => navigation.setOptions({ title: ID_MESSAGES.title }), [navigation]);
  const [preview] = useState(() => ({ scope: new AccountScope("preview-student"), service: new PreviewStudentIdsService(scenario) }));
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    const onEnd = () => setEnded(true);
    preview.scope.signal.addEventListener("abort", onEnd, { once: true });
    return () => {
      preview.scope.signal.removeEventListener("abort", onEnd);
      preview.scope.end();
    };
  }, [preview]);
  const close = ended || shouldCloseId(preview.scope, preview.scope.isActive ? preview.scope : null, true);
  useEffect(() => {
    if (close) navigation.goBack();
  }, [close, navigation]);
  if (close) return null;
  return (
    <StudentIdHost
      service={preview.service}
      scope={preview.scope}
      academyId={academyId}
      onSignOut={() => preview.scope.end()}
      footer={<AppearanceToggle />}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingVertical: SPACING.md },
});
