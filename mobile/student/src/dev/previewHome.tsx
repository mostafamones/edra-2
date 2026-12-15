import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { RADII, SPACING, Text, useTheme } from "../design/index.ts";
import type { HomeContext, HomeSeams } from "../features/home/seams.ts";
import { selectionLabel } from "../features/home/selection.ts";
import type { PreviewAcademiesService } from "./previewJoin.ts";
import { PreviewStudentHomeService } from "./previewStudentHome.ts";
import { PREVIEW_JOIN, type PreviewJoinScenario } from "./samples.ts";

const contextLabel = (context: HomeContext) => selectionLabel(context.selection, context.academies) ?? "";

/** A dashed placeholder naming a later milestone's seam and the academy context it received. */
function SeamPanel({ title, context }: { title: string; context: HomeContext }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.panel, { borderColor: colors.border }]}>
      <Text variant="label" tone="muted">
        {PREVIEW_JOIN.seamLabel}
      </Text>
      <Text variant="bodyStrong">{title}</Text>
      <Text variant="caption" tone="muted">
        {contextLabel(context)} · refresh {context.refreshCount}
      </Text>
    </View>
  );
}

function SeamTab({ title, context }: { title: string; context: HomeContext }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={[styles.tab, { paddingTop: insets.top + SPACING.md }]}>
      <Text variant="caption" tone="muted">
        {contextLabel(context)}
      </Text>
      <Text variant="display" accessibilityRole="header">
        {title}
      </Text>
      <SeamPanel title={`${title} destination`} context={context} />
    </ScrollView>
  );
}

const say = (message: string) => Alert.alert(PREVIEW_JOIN.seamLabel, message);

/**
 * Development-only Home bindings. Every joining scenario gets the deterministic student Home feed (as
 * production binds the real one). The shell-seams scenario also binds the bell, the ID shortcut, the content
 * destinations (alerts naming the target and its owning academy) and the Lessons and Work tabs. Nothing
 * contacts a service.
 */
export function previewHomeSeams(scenario: PreviewJoinScenario, academies: PreviewAcademiesService): HomeSeams {
  const feed = new PreviewStudentHomeService(scenario, () => academies.snapshot());
  if (scenario !== "landingShell") return { feed };
  return {
    feed,
    notifications: { open: () => say("Notifications opens here.") },
    id: { open: (academyId) => say(`ID opens on academy ${academyId}.`) },
    navigation: {
      openLesson: ({ academyId, lessonId }) => say(`Lesson ${lessonId} opens in academy ${academyId}.`),
      openClass: ({ academyId, sessionId, scheduleId }) => say(`Class ${sessionId ?? scheduleId} opens in academy ${academyId}.`),
      openAssignment: ({ academyId, assignmentId }) => say(`Assignment ${assignmentId} opens in academy ${academyId}.`),
      openExam: ({ academyId, examId }) => say(`Exam ${examId} opens in academy ${academyId}.`),
      openResults: ({ academyId }) => say(`Results open for ${academyId ?? "All academies"}.`),
      openAttendance: ({ academyId }) => say(`Attendance opens for ${academyId ?? "All academies"}.`),
    },
    tabs: {
      lessons: (context) => <SeamTab title="Lessons" context={context} />,
      work: (context) => <SeamTab title="Work" context={context} />,
    },
  };
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderStyle: "dashed", borderRadius: RADII.md, padding: SPACING.md, gap: SPACING.xxs },
  tab: { paddingHorizontal: SPACING.lg, gap: SPACING.md },
});
