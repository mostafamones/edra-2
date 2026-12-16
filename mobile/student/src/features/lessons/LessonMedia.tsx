import { useEffect, useRef, useState } from "react";
import { Modal, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { LessonPage } from "../../api/studentLessons.ts";
import type { AccountScope } from "../../core/scope.ts";
import { Button, ListRow, SPACING, Text, useTheme } from "../../design/index.ts";
import { LessonPlayer } from "../player/LessonPlayer.tsx";
import { playbackPreferencesFor } from "../player/preferences.ts";
import type { LessonActions } from "./actions.ts";
import { itemView } from "./lessonPage.ts";
import { mediaNeighbor } from "./media.ts";
import { PrivateDocument } from "./PrivateDocument.tsx";

type Props = {
  page: LessonPage;
  scope: AccountScope;
  playback: NonNullable<LessonActions["playback"]>;
  itemId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  onReload: () => void;
};

/** Keep credentials, callbacks and lesson content out of navigation state on both tabs. */
export function LessonMedia({ page, scope, playback, itemId, onSelect, onClose, onReload }: Props) {
  const { colors } = useTheme();
  const { academy, lesson } = page;
  const [documentId, setDocumentId] = useState<string | null>(null);
  const completed = useRef(new Set<string>());
  const index = lesson.items.findIndex((item) => item.id === itemId);
  const item = lesson.items[index];
  const allowed = scope.isActive && academy.access === "active" && !!mediaNeighbor(lesson, item);
  useEffect(() => {
    if (!allowed) onClose();
  }, [allowed, onClose]);
  if (!allowed || !item) return null;
  const ref = { academyId: academy.id, lessonId: lesson.id, itemId, title: item.title };
  const document = item.kind === "document" || documentId === itemId;
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>
      <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={{ alignItems: "flex-start" }}>
          <Button label="Back to lesson" leadingIcon="chevron-left" variant="ghost" onPress={onClose} />
        </View>
        {document ? (
          <PrivateDocument key={itemId} item={ref} scope={scope} service={playback.service} onRefused={onReload} />
        ) : (
          <LessonPlayer {...playback} scope={scope} preferences={playbackPreferencesFor(scope)} item={ref}
            title={item.title} subtitle={lesson.title} academyName={academy.name} resumeHint={item.progress?.positionSeconds}
            previous={mediaNeighbor(lesson, lesson.items[index - 1])} next={mediaNeighbor(lesson, lesson.items[index + 1])}
            onNavigate={onSelect} onRefused={onReload} onDocument={() => setDocumentId(itemId)}
            onProgress={(progress) => {
              if (!progress.completed || item.progress?.completed || completed.current.has(itemId)) return;
              completed.current.add(itemId);
              onReload();
            }}>
            {(["Lesson", "Resources"] as const).map((group) => {
              const rows = lesson.items.filter((entry) => (entry.kind === "explanation") === (group === "Lesson"));
              if (!rows.length) return null;
              return <View key={group} style={{ gap: SPACING.xs }}>
                <Text variant="section" style={{ paddingHorizontal: SPACING.md }} accessibilityRole="header">{group}</Text>
                {rows.map((entry) => {
                  const view = itemView(entry, lesson);
                  const target = mediaNeighbor(lesson, entry);
                  return <ListRow key={entry.id} title={entry.title} subtitle={view.subtitle}
                    leadingIcon={view.locked ? "lock-password" : view.icon}
                    trailingTitle={entry.id === itemId ? "Current" : undefined}
                    onPress={target && entry.id !== itemId ? () => onSelect(entry.id) : undefined} />;
                })}
              </View>;
            })}
          </LessonPlayer>
        )}
      </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}
