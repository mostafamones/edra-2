import { useEffect, useLayoutEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { STUDENT_SCHEME } from "../appIdentity.ts";
import { AccountScope } from "../core/scope.ts";
import { Button, Hairline, ListRow, RADII, SPACING, Text, useTheme } from "../design/index.ts";
import { JoiningRoot } from "../features/joining/JoiningRoot.tsx";
import type { HomeSeams } from "../features/home/seams.ts";
import type { LessonTarget, LessonsDestinationProps, LessonsDestinations, UnitTarget } from "../features/lessons/destinations.ts";
import { LessonsTab } from "../features/lessons/LessonsTab.tsx";
import { LinkIntake } from "../links/intake.ts";
import { PendingInvitationStore } from "../links/pendingInvitation.ts";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { memoryItems } from "./DevJoin.tsx";
import { AppearanceToggle } from "./DevRegistration.tsx";
import { PreviewStudentHomeService } from "./previewStudentHome.ts";
import { PreviewJoinService } from "./previewJoin.ts";
import { PreviewLessonsService, academiesScenario } from "./previewLessons.ts";
import { PREVIEW_JOIN, PREVIEW_LESSONS, type PreviewLessonsScenario } from "./samples.ts";

/** Development-only list of Lessons library scenarios. */
export function DevLessonsScenarios({ navigation }: RootScreenProps<"DevLessonsScenarios">) {
  const { colors } = useTheme();
  const entries = Object.entries(PREVIEW_LESSONS.scenarios) as [PreviewLessonsScenario, string][];
  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.list}>
      <Hairline />
      {entries.map(([scenario, label], index) => (
        <ListRow
          key={scenario}
          title={label}
          leadingIcon="book-open-01"
          showChevron
          showDivider={index < entries.length - 1}
          onPress={() => navigation.navigate("DevLessons", { scenario })}
        />
      ))}
      <Hairline />
    </ScrollView>
  );
}

/**
 * The production Home shell and Lessons tab over deterministic preview academies and a preview library,
 * with a preview account scope and an in-memory intake. Nothing reaches a backend or the session. Only the
 * destinations scenario binds placeholder unit and lesson pages for milestone 13's seams.
 */
export function DevLessons({ navigation, route }: RootScreenProps<"DevLessons">) {
  const { scenario } = route.params;
  useLayoutEffect(() => navigation.setOptions({ headerShown: false }), [navigation]);
  const [preview] = useState(() => {
    const join = new PreviewJoinService(academiesScenario(scenario));
    const lessons = new PreviewLessonsService(scenario);
    const destinations: LessonsDestinations | undefined = scenario === "lessonsDestinations" ? { unit: PreviewUnit, lesson: PreviewLesson } : undefined;
    const home: HomeSeams = {
      feed: new PreviewStudentHomeService(academiesScenario(scenario), () => join.academies.snapshot()),
      lesson: destinations?.lesson,
      tabs: { lessons: (context) => <LessonsTab context={context} service={lessons} destinations={destinations} /> },
    };
    return {
      join,
      home,
      scope: new AccountScope("preview-student"),
      links: new LinkIntake(new PendingInvitationStore(memoryItems()), { scheme: STUDENT_SCHEME, trustedHosts: ["learn.edra.invalid"] }),
    };
  });
  useEffect(() => () => preview.scope.end(), [preview]);
  const leave = () => {
    preview.scope.end();
    navigation.goBack();
  };
  return (
    <JoiningRoot
      next="done"
      scope={preview.scope}
      invitations={preview.join.services}
      academies={preview.join.academies}
      links={preview.links}
      home={preview.home}
      openScanner={() => {}}
      openUrl={() => {}}
      onSignOut={leave}
      onSetupRequired={leave}
      footer={<AppearanceToggle />}
    />
  );
}

/** Placeholder for milestone 13's unit page: shows the typed target it received. */
function PreviewUnit({ target, context, openLesson, close }: LessonsDestinationProps<UnitTarget>) {
  return (
    <SeamPage
      title={target.title}
      lines={[`academy ${target.academyId}`, `unit ${target.unitId}`, `show ${target.show}`, `account ${context.scope.userId}`]}
      action={openLesson ? { label: "Open a lesson", onPress: () => openLesson({ academyId: target.academyId, lessonId: target.unitId, title: PREVIEW_LESSONS.titles.gravity }) } : undefined}
      close={close}
    />
  );
}

/** Placeholder for milestone 13's lesson page. */
function PreviewLesson({ target, close }: LessonsDestinationProps<LessonTarget>) {
  return <SeamPage title={target.title} lines={[`academy ${target.academyId}`, `lesson ${target.lessonId}`]} close={close} />;
}

function SeamPage({ title, lines, action, close }: { title: string; lines: string[]; action?: { label: string; onPress: () => void }; close: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + SPACING.xl }]}>
      <View style={[styles.panel, { borderColor: colors.border }]}>
        <Text variant="label" tone="muted">
          {PREVIEW_JOIN.seamLabel}
        </Text>
        <Text variant="bodyStrong">{title}</Text>
        {lines.map((line) => (
          <Text key={line} variant="caption" tone="muted">
            {line}
          </Text>
        ))}
      </View>
      {action ? <Button label={action.label} variant="secondary" onPress={action.onPress} /> : null}
      <Button label="Back" variant="ghost" onPress={close} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { paddingVertical: SPACING.md },
  page: { padding: SPACING.lg, gap: SPACING.md },
  panel: { borderWidth: 1, borderStyle: "dashed", borderRadius: RADII.md, padding: SPACING.md, gap: SPACING.xxs },
});
