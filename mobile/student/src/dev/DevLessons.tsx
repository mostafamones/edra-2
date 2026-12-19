import { createPreviewAttendance } from "./previewAttendance.ts";
import { createPreviewResults } from "./previewResults.ts";
import { PreviewWork } from "./previewWork.ts";
import { PreviewExams } from "./previewExams.ts";
import { useEffect, useLayoutEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet } from "react-native";

import { STUDENT_SCHEME } from "../appIdentity.ts";
import { AccountScope } from "../core/scope.ts";
import { Hairline, ListRow, SPACING, useTheme } from "../design/index.ts";
import { JoiningRoot } from "../features/joining/JoiningRoot.tsx";
import type { HomeSeams } from "../features/home/seams.ts";
import type { LessonActionContext, LessonActions } from "../features/lessons/actions.ts";
import { LESSON_PAGES, LessonsTab } from "../features/lessons/LessonsTab.tsx";
import { LinkIntake } from "../links/intake.ts";
import { PendingInvitationStore } from "../links/pendingInvitation.ts";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { memoryItems } from "./DevJoin.tsx";
import { AppearanceToggle } from "./DevRegistration.tsx";
import { PreviewStudentHomeService } from "./previewStudentHome.ts";
import { PreviewJoinService } from "./previewJoin.ts";
import { PreviewPlaybackService } from "./previewPlayback.ts";
import { PreviewLessonsService, academiesScenario } from "./previewLessons.ts";
import { PREVIEW_JOIN, PREVIEW_LESSONS, type PreviewLessonsScenario } from "./samples.ts";

/** Development-only list of Lessons library scenarios. */
export function DevLessonsScenarios({ navigation }: RootScreenProps<"DevLessonsScenarios">) {
  const { colors } = useTheme();
  const entries = Object.entries(PREVIEW_LESSONS.scenarios) as [PreviewLessonsScenario, string][];
  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.list}>
      <AppearanceToggle />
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
 * with a preview account scope and an in-memory intake. Nothing reaches a backend or the session. Every
 * scenario binds the production unit and lesson pages; only the action seams scenario binds the later flows.
 */
export function DevLessons({ navigation, route }: RootScreenProps<"DevLessons">) {
  const { scenario } = route.params;
  useLayoutEffect(() => navigation.setOptions({ headerShown: false }), [navigation]);
  const [preview] = useState(() => {
    const join = new PreviewJoinService(academiesScenario(scenario));
    const lessons = new PreviewLessonsService(scenario);
    const pages = { service: lessons, actions: scenario === "lessonsActions" ? previewActions() : { lessonAccess: lessons.access, playback: { service: new PreviewPlaybackService("playerStream", scenario === "lessonsOne" ? "image" : "document"), youtubeOrigin: "https://learn.edra.invalid" } } };
    const home: HomeSeams = {
      work: new PreviewWork(new PreviewExams()),
      records: { results: createPreviewResults(() => join.academies.snapshot()), attendance: createPreviewAttendance() },
      feed: new PreviewStudentHomeService(academiesScenario(scenario), () => join.academies.snapshot()),
      lesson: LESSON_PAGES.lesson,
      lessonPages: pages,
      tabs: { lessons: (context) => <LessonsTab context={context} service={lessons} pages={pages} /> },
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

/**
 * Development-only bindings for the later flows' typed seams: each shows the typed request it received in a
 * system alert. Production binds none, so the lesson page hides these controls there.
 */
function previewActions(): LessonActions {
  const show = (seam: string, request: LessonActionContext & Record<string, unknown>) => {
    const { reload: _reload, ...fields } = request;
    Alert.alert(`${PREVIEW_JOIN.seamLabel}: ${seam}`, Object.entries(fields).map(([key, value]) => `${key}: ${String(value)}`).join("\n"));
  };
  return {
    play: (request) => show("play", request),
    openDocument: (request) => show("openDocument", request),
    openAssessment: (request) => show("openAssessment", request),
    redeemCoupon: (request) => show("redeemCoupon", request),
    extendAccess: (request) => show("extendAccess", request),
  };
}

const styles = StyleSheet.create({
  list: { paddingVertical: SPACING.md },
});
