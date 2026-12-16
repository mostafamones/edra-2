import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AccountScope } from "../core/scope.ts";
import { Hairline, ListRow, SPACING, Text, useTheme } from "../design/index.ts";
import { LessonAccess } from "../features/lessons/access/LessonAccess.tsx";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { AppearanceToggle } from "./DevRegistration.tsx";
import { PreviewLessonAccessService } from "./previewLessonAccess.ts";
import { PREVIEW_ACCESS, type PreviewAccessScenario } from "./samples.ts";

/** Development-only list of lesson access scenarios. */
export function DevLessonAccessScenarios({ navigation }: RootScreenProps<"DevLessonAccessScenarios">) {
  const { colors } = useTheme();
  const entries = Object.entries(PREVIEW_ACCESS.scenarios) as [PreviewAccessScenario, string][];
  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.list}>
      <Hairline />
      {entries.map(([scenario, label], index) => (
        <ListRow
          key={scenario}
          title={label}
          leadingIcon="calendar-03"
          showChevron
          showDivider={index < entries.length - 1}
          onPress={() => navigation.navigate("DevLessonAccess", { scenario })}
        />
      ))}
      <Hairline />
    </ScrollView>
  );
}

/**
 * The reusable access component on a stand-in lesson page over an in-memory service, with a preview account
 * scope. The page rereads the preview lesson after every outcome, as the lesson page does. Nothing reaches a
 * backend or the session. The coupon scenarios accept only `PREVIEW_ACCESS.code`.
 */
export function DevLessonAccess({ route }: RootScreenProps<"DevLessonAccess">) {
  const { scenario } = route.params;
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [preview] = useState(() => ({ service: new PreviewLessonAccessService(scenario), scope: new AccountScope("preview-student") }));
  const [lesson, setLesson] = useState(() => preview.service.read());
  useEffect(() => () => preview.scope.end(), [preview]);
  const reread = () => setLesson(preview.service.read());
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + SPACING.xl }]}
    >
      <View style={styles.header}>
        <Text variant="caption" tone="muted">
          {lesson.academyName}
        </Text>
        <Text variant="title" accessibilityRole="header">
          {lesson.title}
        </Text>
      </View>
      <LessonAccess
        input={lesson}
        service={preview.service}
        scope={preview.scope}
        onGranted={reread}
        onReread={reread}
        onOpenPrerequisite={() => {}}
      />
      {lesson.couponType ? (
        <Text variant="caption" tone="muted" selectable>
          {PREVIEW_ACCESS.code}
        </Text>
      ) : null}
      <AppearanceToggle />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { paddingVertical: SPACING.md },
  page: { padding: SPACING.md, gap: SPACING.lg },
  header: { gap: SPACING.xxs },
});
