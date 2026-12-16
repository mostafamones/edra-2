import { useEffect, useLayoutEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { AccountScope } from "../core/scope.ts";
import { Hairline, LAYOUT, ListRow, SPACING, Text, useTheme } from "../design/index.ts";
import { LessonPlayer } from "../features/player/LessonPlayer.tsx";
import type { PlayerNeighbor } from "../features/player/neighbors.ts";
import { PlaybackPreferences } from "../features/player/preferences.ts";
import type { RootScreenProps } from "../navigation/RootNavigator.tsx";
import { useModel, useServices } from "../services.tsx";
import { AppearanceToggle } from "./DevRegistration.tsx";
import { PREVIEW_PLAYER_IDS, PreviewPlaybackService } from "./previewPlayback.ts";
import { PREVIEW_PLAYER, type PreviewPlayerScenario } from "./samples.ts";

const TITLES = [PREVIEW_PLAYER.titles.first, PREVIEW_PLAYER.titles.second, PREVIEW_PLAYER.titles.third];

/** Development-only list of player scenarios. */
export function DevPlayerScenarios({ navigation }: RootScreenProps<"DevPlayerScenarios">) {
  const { colors } = useTheme();
  const entries = Object.entries(PREVIEW_PLAYER.scenarios) as [PreviewPlayerScenario, string][];
  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.list}>
      <Hairline />
      {entries.map(([scenario, label], index) => (
        <ListRow
          key={scenario}
          title={label}
          leadingIcon="play"
          showChevron
          showDivider={index < entries.length - 1}
          onPress={() => navigation.navigate("DevPlayer", { scenario })}
        />
      ))}
      <Hairline />
    </ScrollView>
  );
}

/**
 * The production player over a deterministic preview service, a preview account scope and public sample
 * media, with the service's request log below. Previous/Next and auto-advance move between three preview
 * videos; like the production route, it closes when the preview account ends.
 */
export function DevPlayer({ navigation, route }: RootScreenProps<"DevPlayer">) {
  const { scenario } = route.params;
  const { configuration } = useServices();
  const [preview] = useState(() => ({
    scope: new AccountScope("preview-student"),
    service: new PreviewPlaybackService(scenario),
    preferences: new PlaybackPreferences(),
  }));
  useModel(preview.service);
  const [autoAdvanced, setAutoAdvanced] = useState(false);
  const [index, setIndex] = useState(0);
  const [ended, setEnded] = useState(false);
  useLayoutEffect(() => navigation.setOptions({ title: PREVIEW_PLAYER.titles.lesson }), [navigation]);
  useEffect(() => {
    const onEnd = () => setEnded(true);
    preview.scope.signal.addEventListener("abort", onEnd, { once: true });
    const timer = scenario === "playerAccountEnds" ? setTimeout(() => preview.scope.end(), 10_000) : null;
    return () => {
      if (timer) clearTimeout(timer);
      preview.scope.signal.removeEventListener("abort", onEnd);
      preview.scope.end();
    };
  }, [preview, scenario]);
  useEffect(() => {
    if (ended) navigation.goBack();
  }, [ended, navigation]);
  if (ended) return null;

  const neighbor = (at: number): PlayerNeighbor<number> | null =>
    at >= 0 && at < TITLES.length ? { target: at, title: TITLES[at], kind: "video", eligible: true } : null;
  const next = index < TITLES.length - 1 ? neighbor(index + 1) : { target: -1, title: "Preview: next lesson", kind: "other" as const, eligible: false, lesson: true };
  const origin = configuration.status === "configured" ? configuration.configuration.apiOrigin : "https://learn.example.invalid";

  return (
    <LessonPlayer<number>
      service={preview.service}
      scope={preview.scope}
      preferences={preview.preferences}
      youtubeOrigin={origin}
      item={{ academyId: PREVIEW_PLAYER_IDS.academy, lessonId: PREVIEW_PLAYER_IDS.lesson, itemId: PREVIEW_PLAYER_IDS.items[index], title: TITLES[index] }}
      title={TITLES[index]}
      subtitle={`Lesson 4 of 8 · ${index + 1} of ${TITLES.length} videos`}
      academyName="Preview Academy"
      previous={neighbor(index - 1)}
      next={next}
      autoAdvanced={autoAdvanced}
      onNavigate={(target, reason) => {
        setAutoAdvanced(reason === "auto");
        if (target >= 0) setIndex(target);
      }}
    >
      <View style={styles.log}>
        <Text variant="overline" tone="muted">
          Preview requests
        </Text>
        {preview.service.log.map((entry, at) => (
          <Text key={`${preview.service.log.length - at}`} variant="caption" tone="muted" selectable>
            {entry}
          </Text>
        ))}
        <AppearanceToggle />
      </View>
    </LessonPlayer>
  );
}

const styles = StyleSheet.create({
  list: { paddingVertical: SPACING.md },
  log: { paddingHorizontal: LAYOUT.screenInset, paddingTop: SPACING.md, gap: SPACING.xxs },
});
