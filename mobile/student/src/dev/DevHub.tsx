import { Linking, ScrollView, StyleSheet, View } from "react-native";

import { Hairline, LAYOUT, ListRow, SPACING, StatusBadge, Text, useTheme } from "../design/index.ts";
import { redactToken } from "../links/deepLinks.ts";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { useModel, useServices } from "../services.tsx";
import { SAMPLE_LINKS } from "./samples.ts";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="overline" tone="muted" style={styles.sectionTitle}>
        {title}
      </Text>
      <Hairline />
      {children}
    </View>
  );
}

/**
 * Development entry (`__DEV__` only): reaches every registered route, feeds sample links through the real
 * intake (in-process or via the OS) and shows configuration and session state without secrets.
 */
export function DevHub({ navigation }: RootScreenProps<"DevHub">) {
  const { colors } = useTheme();
  const { configuration, session, links } = useServices();
  const { state, userId } = useModel(session);
  const { pending } = useModel(links);

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <Section title="Navigation">
        <ListRow title="Component gallery" leadingIcon="school-01" showChevron showDivider onPress={() => navigation.navigate("DevGallery")} />
        <ListRow
          title="Push route probe"
          leadingIcon="play"
          showChevron
          showDivider
          onPress={() => navigation.push("DevRouteProbe", { depth: 1 })}
        />
        <ListRow title="Production flow" leadingIcon="home-07" showChevron showDivider onPress={() => navigation.navigate("Bootstrap")} />
        <ListRow title="Sign-in preview" leadingIcon="lock-password" showChevron showDivider onPress={() => navigation.navigate("DevSignIn")} />
        <ListRow title="Create account preview" leadingIcon="user-circle" showChevron showDivider onPress={() => navigation.navigate("DevCreateAccount")} />
        <ListRow title="Recovery preview" leadingIcon="smart-phone-01" showChevron showDivider onPress={() => navigation.navigate("DevRecoverPassword")} />
        <ListRow title="Setup preview" leadingIcon="school-01" showChevron showDivider onPress={() => navigation.navigate("DevSetupScenarios")} />
        <ListRow title="Joining preview" leadingIcon="qr-code" showChevron showDivider onPress={() => navigation.navigate("DevJoinScenarios")} />
        <ListRow title="Student ID preview" leadingIcon="qr-code" showChevron showDivider onPress={() => navigation.navigate("DevStudentIdScenarios")} />
        <ListRow title="Lessons preview" leadingIcon="book-open-01" showChevron showDivider onPress={() => navigation.navigate("DevLessonsScenarios")} />
        <ListRow title="Player preview" leadingIcon="play" showChevron showDivider onPress={() => navigation.navigate("DevPlayerScenarios")} />
        <ListRow title="Lesson access preview" leadingIcon="calendar-03" showChevron showDivider onPress={() => navigation.navigate("DevLessonAccessScenarios")} />
        <ListRow title="Profile & Settings preview" leadingIcon="user-circle" showChevron showDivider onPress={() => navigation.navigate("DevProfileScenarios")} />
        <ListRow title="Notifications & Announcements preview" leadingIcon="notification-02" showChevron showDivider onPress={() => navigation.navigate("DevNotificationsScenarios")} />
        <ListRow title="Global Search preview" leadingIcon="search-01" showChevron onPress={() => navigation.navigate("DevSearchScenarios")} />
      </Section>

      <Section title="Deep links">
        <ListRow
          title="Pending invitation"
          subtitle={pending ? `${pending.kind} · ${redactToken(pending.token)}` : "None"}
          leadingIcon="qr-code"
          showChevron
          showDivider
          onPress={() => navigation.navigate("DevInvitation")}
        />
        {SAMPLE_LINKS.map((sample) => (
          <ListRow
            key={sample.id}
            title={sample.label}
            leadingIcon="add-01"
            showDivider
            onPress={() => void links.receive(sample.url)}
            trailingAction={{
              label: "Via OS",
              accessibilityLabel: `Open ${sample.label} through the system`,
              onPress: () => void Linking.openURL(sample.url).catch(() => {}),
            }}
          />
        ))}
      </Section>

      <Section title="Session">
        <ListRow
          title="Configuration"
          leadingIcon="information-circle"
          showDivider
          trailing={
            <StatusBadge
              label={configuration.status}
              tone={configuration.status === "configured" ? "success" : configuration.status === "invalid" ? "danger" : "neutral"}
            />
          }
        />
        <ListRow
          title="Session"
          subtitle={userId ? `User ${userId.slice(0, 8)}…` : undefined}
          leadingIcon="user-circle"
          showDivider
          trailing={<StatusBadge label={state} tone={state === "authenticated" ? "success" : state === "restoreFailed" ? "warning" : "neutral"} />}
        />
        {state === "restoreFailed" ? (
          <ListRow title="Retry restore" leadingIcon="refresh" showDivider onPress={() => void session.retryRestore()} />
        ) : null}
        {state === "authenticated" ? (
          <ListRow title="Sign out" leadingIcon="cancel-01" onPress={() => void session.signOut()} />
        ) : null}
      </Section>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: SPACING.xxl },
  section: { marginTop: SPACING.lg },
  sectionTitle: { paddingHorizontal: LAYOUT.screenInset, paddingBottom: SPACING.xs },
});
