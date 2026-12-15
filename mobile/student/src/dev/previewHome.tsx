import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { RADII, SPACING, Text, useTheme } from "../design/index.ts";
import type { HomeContext, HomeSeams } from "../features/home/seams.ts";
import { selectionLabel } from "../features/home/selection.ts";
import { PREVIEW_JOIN } from "./samples.ts";

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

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

/**
 * Development-only bindings for every Home seam: a preferred name with unread notifications, the bell, the
 * ID shortcut (the student ID preview when `openId` is given), the milestone 10 sections and the Lessons and Work tabs. Placeholders name the seam and the
 * academy context they received; nothing contacts a service.
 */
export function previewHomeSeams(openId?: (academyId: string | null) => void): HomeSeams {
  return {
    summary: {
      read: async ({ signal }) => {
        await wait(400, signal);
        return signal?.aborted ? null : { preferredName: PREVIEW_JOIN.preferredName, hasUnread: true };
      },
    },
    notifications: { open: () => Alert.alert(PREVIEW_JOIN.seamLabel, "Notifications opens here.") },
    id: { open: openId ?? ((academyId) => Alert.alert(PREVIEW_JOIN.seamLabel, `ID opens on academy ${academyId ?? "All academies"}.`)) },
    content: {
      continueLearning: (context) => <SeamPanel title="Continue learning" context={context} />,
      today: (context) => <SeamPanel title="Today" context={context} />,
      records: (context) => <SeamPanel title="My records" context={context} />,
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
