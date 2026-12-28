import { useEffect, useRef, useState } from "react";
import { Modal, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { LessonPage } from "../../api/studentLessons.ts";
import type { AccountScope } from "../../core/scope.ts";
import { Icon, ListRow, RADII, useTheme } from "../../design/index.ts";
import { BackHeader } from "../exams/ExamSummary.tsx";
import { LessonPlayer } from "../player/LessonPlayer.tsx";
import { playbackPreferencesFor } from "../player/preferences.ts";
import type { LessonActions } from "./actions.ts";
import { itemView } from "./lessonPage.ts";
import { PAGE_MESSAGES } from "./messages.ts";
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
  const [autoTarget, setAutoTarget] = useState<string | null>(null);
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
  const edraGreen = colors.scheme === "dark" ? "#026630" : "#008236";
  const currentRowBg = colors.scheme === "dark" ? "rgba(2, 102, 48, 0.22)" : colors.primaryTint;
  const isResource = (entry: typeof item) => entry.kind === "document" || entry.kind === "answer";
  const isVideo = (entry: typeof item) => entry.kind === "explanation";
  const rows = (resources: boolean) =>
    lesson.items
      .filter((entry) => (resources ? isResource(entry) : isVideo(entry)))
      .map((entry) => {
        const view = itemView(entry, lesson);
        const current = entry.id === itemId;
        const canOpen = !current && !!mediaNeighbor(lesson, entry);
        const leading = current ? (
          <View style={{ width: 40, height: 40, borderRadius: RADII.md, backgroundColor: edraGreen, alignItems: "center", justifyContent: "center" }}>
            <Icon name={view.completed ? "checkmark-circle-02" : "play"} size={20} color="#FFFFFF" />
          </View>
        ) : view.completed ? (
          <View style={{ width: 40, height: 40, borderRadius: RADII.md, backgroundColor: colors.status.success.background, alignItems: "center", justifyContent: "center" }}>
            <Icon name="checkmark-circle-02" size={20} color={colors.status.success.foreground} />
          </View>
        ) : undefined;
        return <View key={entry.id} style={current ? { backgroundColor: currentRowBg } : undefined}>
          <ListRow title={entry.title} subtitle={current ? "Current" : view.subtitle} showDivider showChevron={canOpen}
            leading={leading}
            leadingIcon={view.locked ? "lock-password" : view.completed ? "checkmark-circle-02" : view.icon}
            onPress={canOpen ? () => { setAutoTarget(null); onSelect(entry.id); } : undefined} />
        </View>;
      });
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>
        <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.background }}>
          <BackHeader label={page.place.path[0]?.title ?? lesson.title} onPress={onClose} />
          {document ? (
            <PrivateDocument key={itemId} item={ref} scope={scope} service={playback.service} onRefused={onReload} />
          ) : (
            <LessonPlayer {...playback} scope={scope} preferences={playbackPreferencesFor(scope)} item={ref}
              title={lesson.title} subtitle={lesson.progress ? PAGE_MESSAGES.activities(lesson.progress.completed, lesson.progress.total) : null}
              resources={lesson.items.some(isResource) ? rows(true) : null} startInResources={isResource(item)} academyName={academy.name} resumeHint={item.progress?.positionSeconds}
              previous={mediaNeighbor(lesson, lesson.items[index - 1])} next={mediaNeighbor(lesson, lesson.items[index + 1])}
              autoAdvanced={autoTarget === itemId}
              onNavigate={(target, reason) => {
                setAutoTarget(reason === "auto" ? target : null);
                onSelect(target);
              }} onRefused={onReload} onDocument={() => setDocumentId(itemId)}
              onProgress={(progress) => {
                if (!progress.completed || item.progress?.completed || completed.current.has(itemId)) return;
                completed.current.add(itemId);
                onReload();
              }}>
              {rows(false)}
            </LessonPlayer>
          )}
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}
