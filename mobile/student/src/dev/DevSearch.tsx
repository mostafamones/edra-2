import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { Hairline, LAYOUT, ListRow, SPACING, Sheet, Text, useTheme } from "../design/index.ts";
import type { HomeContext } from "../features/home/seams.ts";
import { ALL_ACADEMIES, type HomeSelection } from "../features/home/selection.ts";
import { SearchScreen } from "../features/search/SearchScreen.tsx";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { useModel } from "../services.tsx";
import { createPreviewAcademicNotesService } from "./previewAcademicNotes.ts";
import { getSharedPreviewAccount } from "./previewAccountSession.ts";
import { createPreviewSearch } from "./previewSearch.ts";
import { PREVIEW_SEARCH, type PreviewSearchScenario } from "./samples.ts";

export function DevSearchScenarios({ navigation }: RootScreenProps<"DevSearchScenarios">) {
  const { colors } = useTheme();
  const entries = Object.entries(PREVIEW_SEARCH.scenarios) as [PreviewSearchScenario, string][];

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <View style={styles.section}>
        <Text variant="overline" tone="muted" style={styles.sectionTitle}>
          Global Search
        </Text>
        <Hairline />
        {entries.map(([scenario, label], index) => (
          <ListRow
            key={scenario}
            title={label}
            leadingIcon="search-01"
            showChevron
            showDivider={index < entries.length - 1}
            onPress={() => navigation.navigate("DevSearch", { scenario })}
          />
        ))}
      </View>

      <View style={styles.section}>
        <Text variant="overline" tone="muted" style={styles.sectionTitle}>
          Shared preview account
        </Text>
        <Hairline />
        <ListRow
          title="Profile & Settings (same preview account)"
          leadingIcon="settings-02"
          showChevron
          onPress={() => navigation.navigate("DevProfile", { scenario: "profileConnected" })}
        />
      </View>
    </ScrollView>
  );
}

export function DevSearch({ route, navigation }: RootScreenProps<"DevSearch">) {
  const { scenario } = route.params;
  const [shared] = useState(() => getSharedPreviewAccount());
  const saveRecentSearches = useModel(shared.preferences).value.saveRecentSearches;
  const [selection, setSelection] = useState<HomeSelection>(ALL_ACADEMIES);
  const [opened, setOpened] = useState<string | null>(null);
  // Search returns preview academic notes; without a bound service their rows would open nothing.
  const [academicNotesService] = useState(() => createPreviewAcademicNotesService());

  const preview = useMemo(
    () => createPreviewSearch(scenario, shared.scope, shared.searchHistory),
    [scenario, shared],
  );
  const context: HomeContext = useMemo(
    () => ({
      scope: shared.scope,
      selection,
      academies: preview.academies,
      detail: null,
      refreshCount: 0,
      openWork: (target) =>
        setOpened(
          "assignmentId" in target
            ? `Opened Assignment (${target.assignmentId})`
            : `Opened Exam (${target.examId})`,
        ),
      shell: {
        reloadAcademies: () => {},
        refreshLearning: () => {},
        avatarUrl: null,
        select: setSelection,
        offersAll: preview.academies.length > 1,
        preferredName: "Preview Student",
        openScanner: () => setOpened("Opened QR scanner"),
        openPaste: () => setOpened("Opened invite paste"),
        signOut: () => navigation.goBack(),
      },
    }),
    [shared.scope, selection, preview.academies, navigation],
  );

  return (
    <>
      <SearchScreen
        context={context}
        service={preview.service}
        academicNotesService={academicNotesService}
        history={preview.history}
        saveRecentSearches={saveRecentSearches}
        initialQuery={preview.initialQuery}
        onClose={() => navigation.goBack()}
        openUnit={(target) =>
          setOpened(
            target.focusSectionId
              ? `Opened Unit "${target.title}" focused on section ${target.focusSectionId}`
              : `Opened Unit "${target.title}"`,
          )
        }
        openLesson={(target) => setOpened(`Opened Lesson "${target.title}"`)}
      />
      <Sheet visible={opened !== null} title="Preview destination" onClose={() => setOpened(null)}>
        <Text variant="body">{opened ?? ""}</Text>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: SPACING.xxl },
  section: { marginTop: SPACING.lg },
  sectionTitle: { paddingHorizontal: LAYOUT.screenInset, paddingBottom: SPACING.xs },
});
