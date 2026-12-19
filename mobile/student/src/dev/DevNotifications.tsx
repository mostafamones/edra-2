import { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { AccountScope } from "../core/scope.ts";
import { Hairline, LAYOUT, ListRow, SPACING, Sheet, Text, useTheme } from "../design/index.ts";
import { NotificationsScreen } from "../features/notifications/NotificationsScreen.tsx";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { useHour12 } from "../services.tsx";
import {
  PREVIEW_NOTIFICATIONS_ACADEMIES,
  PREVIEW_NOTIFICATIONS_NOW,
  createPreviewNotificationsService,
} from "./previewNotifications.ts";
import { PREVIEW_NOTIFICATIONS, type PreviewNotificationsScenario } from "./samples.ts";

export function DevNotificationsScenarios({ navigation }: RootScreenProps<"DevNotificationsScenarios">) {
  const { colors } = useTheme();
  const entries = Object.entries(PREVIEW_NOTIFICATIONS.scenarios) as [PreviewNotificationsScenario, string][];

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <View style={styles.section}>
        <Text variant="overline" tone="muted" style={styles.sectionTitle}>
          Notifications &amp; Announcements
        </Text>
        <Hairline />
        {entries.map(([scenario, label], index) => (
          <ListRow
            key={scenario}
            title={label}
            leadingIcon={
              scenario.startsWith("academicNote")
                ? "notebook"
                : scenario.startsWith("announcement")
                  ? "megaphone-01"
                  : "notification-02"
            }
            showChevron
            showDivider={index < entries.length - 1}
            onPress={() => navigation.navigate("DevNotifications", { scenario })}
          />
        ))}
      </View>
    </ScrollView>
  );
}

export function DevNotifications({ route, navigation }: RootScreenProps<"DevNotifications">) {
  const { scenario } = route.params;
  const hour12 = useHour12();
  const [scope] = useState(() => new AccountScope("preview-notifications-user"));
  const [previewClass, setPreviewClass] = useState<string | null>(null);
  useEffect(() => () => scope.end(), [scope]);

  const preview = useMemo(() => createPreviewNotificationsService(scenario), [scenario]);

  return (
    <>
      <NotificationsScreen
        service={preview.service}
        academicNotesService={preview.academicNotesService}
        scope={scope}
        academies={PREVIEW_NOTIFICATIONS_ACADEMIES}
        initialFilter={preview.initialFilter}
        initialAnnouncement={preview.initialAnnouncement}
        initialAcademicNote={preview.initialAcademicNote}
        initialPickerOpen={preview.initialPickerOpen}
        hour12={hour12}
        now={PREVIEW_NOTIFICATIONS_NOW}
        destinations={{
          openClass: (target) => setPreviewClass(`Opened linked class (${target.sessionId ?? target.scheduleId})`),
          openResults: () => setPreviewClass("Opened Results"),
          openAssignment: (target) => setPreviewClass(`Opened Assignment (${target.assignmentId})`),
          openExam: () => setPreviewClass("Opened Exam overview"),
          openLesson: (target) => setPreviewClass(`Opened Lesson: ${target.title}`),
        }}
        onClose={() => navigation.goBack()}
      />
      <Sheet visible={previewClass !== null} title="Preview destination" onClose={() => setPreviewClass(null)}>
        <Text variant="body">{previewClass ?? ""}</Text>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: SPACING.xxl },
  section: { marginTop: SPACING.lg },
  sectionTitle: { paddingHorizontal: LAYOUT.screenInset, paddingBottom: SPACING.xs },
});
