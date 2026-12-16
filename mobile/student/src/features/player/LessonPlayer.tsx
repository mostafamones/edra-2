import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, AppState, Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { PlaybackRefusal, PlaybackService, StreamMaterial, YouTubeMaterial } from "../../api/studentPlayback.ts";
import type { AccountScope } from "../../core/scope.ts";
import { Button, Hairline, Icon, LabeledSwitch, LAYOUT, SPACING, StatusBadge, Text, useTheme, type IconName } from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { formatTime, PLAYER_MESSAGES, refusalMessage } from "./messages.ts";
import { AUTO_ADVANCE_SECONDS, autoAdvanceTarget, type NavigationReason, type PlayerNeighbor } from "./neighbors.ts";
import { PlayerModel, type PlayerItem, type PlayerProgress } from "./playerModel.ts";
import { speedLabel, type PlaybackPreferences } from "./preferences.ts";
import { SeekBar } from "./SeekBar.tsx";
import { StreamSurface, type FullscreenHandle } from "./StreamSurface.tsx";
import { YouTubeSurface } from "./YouTubeSurface.tsx";

export type LessonPlayerProps<T> = Readonly<{
  service: PlaybackService;
  /** The signed-in account that owns this playback; when it ends, playback stops and nothing is kept. */
  scope: AccountScope;
  /** Shared with Settings: auto-advance and speed. */
  preferences: PlaybackPreferences;
  /** The configured HTTPS student origin for the YouTube embed. */
  youtubeOrigin: string;
  /** The explanation or answer video to play (ids from the lesson detail). */
  item: PlayerItem;
  /** The lesson title under the video. */
  title: string;
  /** e.g. `Lesson 4 of 8 · 1 of 4 activities complete`, from the owner's lesson detail. */
  subtitle?: string | null;
  /** For the suspension message. */
  academyName?: string | null;
  /** The lesson detail's saved position, used until the progress session answers. */
  resumeHint?: number | null;
  autoAdvanced?: boolean;
  previous?: PlayerNeighbor<T> | null;
  next?: PlayerNeighbor<T> | null;
  /** Previous/Next taps, and auto-advance to an eligible next video. Progress is saved first (bounded). */
  onNavigate?: (target: T, reason: NavigationReason) => void;
  /** After every acknowledged checkpoint (watched seconds, completion). */
  onProgress?: (progress: PlayerProgress) => void;
  /** The server stopped playback: read the lesson again for its state. */
  onRefused?: (refusal: PlaybackRefusal) => void;
  /** The item authorized as a document: open it in the document viewer (which authorizes it itself). */
  onDocument?: () => void;
  /** The lesson's own content below the player (Lesson and Resources). */
  children?: ReactNode;
  resources?: ReactNode;
  startInResources?: boolean;
}>;

/**
 * The reusable lesson player: video, controls, title, auto-advance and previous/next. Keyed by the item so a
 * new item is a new playback (new authorization and progress session).
 */
export function LessonPlayer<T>(props: LessonPlayerProps<T>) {
  const { academyId, lessonId, itemId } = props.item;
  return <PlayerBody key={`${props.scope.userId}:${academyId}:${lessonId}:${itemId}`} {...props} />;
}

function PlayerBody<T>(props: LessonPlayerProps<T>) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [resources, setResources] = useState(!!props.startInResources);
  const latest = useRef(props);
  latest.current = props;
  const [model] = useState(
    () =>
      new PlayerModel({
        service: props.service,
        scope: props.scope,
        item: props.item,
        preferences: props.preferences,
        resumeHint: props.resumeHint ?? null,
        callbacks: {
          onProgress: (progress) => latest.current.onProgress?.(progress),
          onRefused: (refusal) => latest.current.onRefused?.(refusal),
        },
      }),
  );
  useModel(model);
  const preferences = useModel(props.preferences);
  const fullscreen = useRef<FullscreenHandle | null>(null);
  const [upNext, setUpNext] = useState<{ remaining: number } | null>(null);

  useEffect(() => {
    model.start(props.autoAdvanced);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") model.foreground();
      else if (state === "background") {
        setUpNext(null);
        model.background();
      }
    });
    return () => {
      subscription.remove();
      model.close();
    };
  }, [model]);

  const phase = model.phase;
  useEffect(() => {
    if (phase.kind === "document") latest.current.onDocument?.();
  }, [phase.kind]);

  // The Up next countdown: cancellable, and only for an eligible next video with auto-advance on. The target
  // is read when it fires, so a re-render with an equal neighbor doesn't restart the timer.
  const target = autoAdvanceTarget(props.next, preferences.autoAdvance);
  // A refused, replaced or closed playback never counts down to the next video.
  const canAdvance = target !== null && phase.kind === "ready";
  const finished = model.finished;
  useEffect(() => {
    if (!upNext) return;
    if (!canAdvance || !finished) return setUpNext(null);
    if (upNext.remaining <= 0) {
      setUpNext(null);
      const current = autoAdvanceTarget(latest.current.next, latest.current.preferences.autoAdvance);
      if (current) void navigate(current, "auto");
      return;
    }
    const timer = setTimeout(() => setUpNext((value) => (value ? { remaining: value.remaining - 1 } : null)), 1000);
    return () => clearTimeout(timer);
  }, [upNext, canAdvance, finished]);

  const ended = async () => {
    // `false` when the playback was refused, closed (unmounted) or replaced while the final save settled.
    if (!(await model.playbackEnded())) return;
    if (autoAdvanceTarget(latest.current.next, latest.current.preferences.autoAdvance)) setUpNext({ remaining: AUTO_ADVANCE_SECONDS });
  };

  /** Saves first (bounded); never navigates after a refusal or unmount, or twice for a double tap. */
  const navigate = async (neighbor: PlayerNeighbor<T>, reason: NavigationReason) => {
    setUpNext(null);
    if (!(await model.leave(3_000))) return;
    if (reason === "auto") {
      const current = autoAdvanceTarget(latest.current.next, latest.current.preferences.autoAdvance);
      if (AppState.currentState !== "active" || !model.finished || !current) return;
      latest.current.onNavigate?.(current.target, reason);
    } else latest.current.onNavigate?.(neighbor.target, reason);
  };

  const source = model.source;
  const duration = model.duration;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={styles.stage}>
        <View style={styles.video}>
          {source?.material.source === "stream" ? (
            <>
              <Poster uri={source.material.thumbnailUrl} hidden={model.position > 0 || model.playing} />
              <StreamSurface model={model} source={source as typeof source & { material: StreamMaterial }} title={props.title} fullscreen={fullscreen} onEnded={() => void ended()} />
            </>
          ) : null}
          {source?.material.source === "youtube" ? (
            <YouTubeSurface model={model} source={source as typeof source & { material: YouTubeMaterial }} origin={props.youtubeOrigin} onEnded={() => void ended()} />
          ) : null}
          <StageStatus model={model} academyName={props.academyName ?? null} />
          {upNext && target ? (
            <UpNext
              title={target.title}
              remaining={upNext.remaining}
              onCancel={() => setUpNext(null)}
              onPlay={() => void navigate(target, "auto")}
            />
          ) : null}
        </View>
        {source?.material.source === "stream" ? (
          <View style={styles.controls}>
            <SeekBar position={model.position} duration={duration} onSeek={(seconds) => model.seekTo(seconds)} />
            <View style={styles.controlRow}>
              <Pressable
                onPress={() => model.togglePlay()}
                accessibilityRole="button"
                accessibilityLabel={model.playing ? PLAYER_MESSAGES.pause : model.finished ? PLAYER_MESSAGES.replay : PLAYER_MESSAGES.play}
                style={({ pressed }) => [styles.playButton, pressed && styles.pressed]}
              >
                <Icon name={model.playing ? "pause" : "play"} size={22} color="#000000" opticallyCenter={!model.playing} />
              </Pressable>
              <ControlButton icon="go-backward-10-sec" label={PLAYER_MESSAGES.back10} onPress={() => model.skip(-10)} />
              <ControlButton icon="go-forward-10-sec" label={PLAYER_MESSAGES.forward10} onPress={() => model.skip(10)} />
              <Text variant="caption" style={styles.time} accessibilityElementsHidden importantForAccessibility="no">
                {`${formatTime(model.position)} / ${formatTime(duration)}`}
              </Text>
              <View style={styles.spacer} />
              <Pressable
                onPress={() => model.cycleSpeed()}
                accessibilityRole="button"
                accessibilityLabel={`${PLAYER_MESSAGES.speed} ${speedLabel(model.speed)}`}
                hitSlop={8}
                style={({ pressed }) => [styles.speed, pressed && styles.pressed]}
              >
                <Text variant="label" style={styles.light}>
                  {speedLabel(model.speed)}
                </Text>
              </Pressable>
              <ControlButton icon="full-screen" label={PLAYER_MESSAGES.fullscreen} onPress={() => fullscreen.current?.enter()} />
            </View>
          </View>
        ) : null}
      </View>

      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
        <View style={styles.heading}>
          <Text variant="title">{props.title}</Text>
          {props.subtitle ? (
            <Text variant="body" tone="muted">
              {props.subtitle}
            </Text>
          ) : null}
          <View style={styles.badges}>
            {model.progress?.completed ? <StatusBadge label={PLAYER_MESSAGES.watched} tone="success" icon="checkmark-circle-02" /> : null}
            {model.trackingState === "untracked" && source ? <StatusBadge label={PLAYER_MESSAGES.untracked} tone="neutral" icon="information-circle" /> : null}
          </View>
        </View>
        <View style={styles.tabs}>
          {props.resources ? <View accessibilityRole="tablist" style={styles.tabList}>
            {(["Lesson", "Resources"] as const).map((label) => {
              const selected = (label === "Resources") === resources;
              return <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected }}
                onPress={() => setResources(label === "Resources")}
                style={[styles.tab, { borderBottomColor: selected ? colors.primary : "transparent" }]}>
                <Text variant="bodyStrong" tone={selected ? "default" : "muted"}>{label}</Text>
              </Pressable>;
            })}
          </View> : null}
          <View style={styles.autoAdvance}>
            <LabeledSwitch label={PLAYER_MESSAGES.autoAdvance} value={preferences.autoAdvance}
              onValueChange={(value) => preferences.setAutoAdvance(value)} />
          </View>
        </View>
        <Hairline />
        {resources && props.resources ? props.resources : props.children}
      </ScrollView>

      {props.previous || props.next ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, SPACING.sm), borderTopColor: colors.hairline }]}>
          {props.previous ? (
            <Button label={PLAYER_MESSAGES.previous} variant="ghost" leadingIcon="chevron-left" onPress={() => void navigate(props.previous!, "previous")} />
          ) : (
            <View />
          )}
          {props.next ? (
            <Button
              label={props.next.lesson ? PLAYER_MESSAGES.nextLesson : PLAYER_MESSAGES.next}
              variant="secondary"
              leadingIcon={props.next.eligible ? undefined : "lock-password"}
              trailingIcon={props.next.eligible ? "chevron-right" : undefined}
              accessibilityLabel={`${props.next.lesson ? PLAYER_MESSAGES.nextLesson : PLAYER_MESSAGES.next}: ${props.next.title}`}
              onPress={() => void navigate(props.next!, "next")}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Poster({ uri, hidden }: { uri: string; hidden: boolean }) {
  if (hidden) return null;
  return <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="contain" accessible={false} />;
}

function ControlButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} style={({ pressed }) => [styles.control, pressed && styles.pressed]}>
      <Icon name={icon} size={24} color="#FFFFFF" />
    </Pressable>
  );
}

/** Loading, placeholder, document, failure and refusal states inside the video frame. */
function StageStatus({ model, academyName }: { model: PlayerModel; academyName: string | null }) {
  const phase = model.phase;
  switch (phase.kind) {
    case "ready":
    case "closed":
      return null;
    case "loading":
      return (
        <View style={styles.overlay}>
          <ActivityIndicator color="#FFFFFF" accessibilityLabel={PLAYER_MESSAGES.loading} />
        </View>
      );
    case "placeholder":
      return <StageMessage icon="clock-01" title={PLAYER_MESSAGES.placeholder} action={PLAYER_MESSAGES.retry} onAction={() => model.retry()} />;
    case "document":
      return <StageMessage icon="file-edit" title={PLAYER_MESSAGES.document} />;
    case "failed":
      return <StageMessage icon="alert-circle" title={PLAYER_MESSAGES.failed[phase.failure]} action={PLAYER_MESSAGES.retry} onAction={() => model.retry()} />;
    case "refused": {
      const message = refusalMessage(phase.refusal, academyName);
      return <StageMessage icon="lock-password" title={message.title} message={message.message} />;
    }
  }
}

function StageMessage({ icon, title, message, action, onAction }: { icon: IconName; title: string; message?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.overlay} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Icon name={icon} size={28} color="#FFFFFF" />
      <Text variant="bodyStrong" style={[styles.light, styles.center]}>
        {title}
      </Text>
      {message ? (
        <Text variant="caption" style={[styles.dim, styles.center]}>
          {message}
        </Text>
      ) : null}
      {action && onAction ? <Button label={action} variant="banner" size="sm" onPress={onAction} /> : null}
    </View>
  );
}

function UpNext({ title, remaining, onCancel, onPlay }: { title: string; remaining: number; onCancel: () => void; onPlay: () => void }) {
  return (
    <View style={[styles.overlay, styles.upNext]} accessibilityLiveRegion="polite">
      <Text variant="caption" style={styles.dim}>
        {`${PLAYER_MESSAGES.upNext} · ${remaining}`}
      </Text>
      <Text variant="bodyStrong" style={[styles.light, styles.center]} numberOfLines={2}>
        {title}
      </Text>
      <View style={styles.upNextActions}>
        <Pressable onPress={onCancel} accessibilityRole="button" style={({ pressed }) => [styles.overlayAction, pressed && styles.pressed]}>
          <Text variant="label" style={styles.light}>
            {PLAYER_MESSAGES.cancel}
          </Text>
        </Pressable>
        <Button label={PLAYER_MESSAGES.playNow} variant="banner" size="sm" leadingIcon="play" onPress={onPlay} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  stage: { backgroundColor: "#000000" },
  video: { width: "100%", aspectRatio: 16 / 9, backgroundColor: "#000000", overflow: "hidden" },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.xl,
    backgroundColor: "rgba(0,0,0,0.72)",
  },
  upNext: { backgroundColor: "rgba(0,0,0,0.82)" },
  upNextActions: { flexDirection: "row", alignItems: "center", gap: SPACING.xs, marginTop: SPACING.xs },
  overlayAction: { minHeight: LAYOUT.minTapTarget, paddingHorizontal: SPACING.md, justifyContent: "center" },
  controls: { marginTop: -16, paddingHorizontal: LAYOUT.screenInset, paddingBottom: SPACING.xs },
  controlRow: { flexDirection: "row", alignItems: "center", gap: SPACING.xs },
  playButton: { width: LAYOUT.minTapTarget - 4, height: LAYOUT.minTapTarget - 4, borderRadius: 20, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  control: { width: LAYOUT.minTapTarget, height: LAYOUT.minTapTarget, alignItems: "center", justifyContent: "center" },
  speed: { minWidth: LAYOUT.minTapTarget, height: LAYOUT.minTapTarget, alignItems: "center", justifyContent: "center" },
  time: { color: "#FFFFFF", fontVariant: ["tabular-nums"] },
  spacer: { flex: 1 },
  pressed: { opacity: 0.6 },
  light: { color: "#FFFFFF" },
  dim: { color: "rgba(255,255,255,0.72)" },
  center: { textAlign: "center" },
  body: { flex: 1 },
  bodyContent: { paddingBottom: SPACING.xl },
  heading: { paddingHorizontal: LAYOUT.screenInset, paddingTop: SPACING.md, gap: SPACING.xxs },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.xs, marginTop: SPACING.xxs },
  tabs: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", paddingHorizontal: LAYOUT.screenInset, columnGap: SPACING.sm },
  tabList: { flexDirection: "row", gap: SPACING.md },
  tab: { justifyContent: "center", minHeight: LAYOUT.minTapTarget, borderBottomWidth: 3 },
  autoAdvance: { marginLeft: "auto", flexShrink: 1 },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: LAYOUT.screenInset,
    paddingTop: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
