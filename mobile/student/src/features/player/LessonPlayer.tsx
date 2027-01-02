import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AccessibilityInfo, ActivityIndicator, Animated, AppState, Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { PlaybackRefusal, PlaybackService, StreamMaterial, YouTubeMaterial } from "../../api/studentPlayback.ts";
import type { AccountScope } from "../../core/scope.ts";
import { Button, Hairline, Icon, LabeledSwitch, LAYOUT, SPACING, StatusBadge, Text, useTheme, type IconName } from "../../design/index.ts";
import { useModel } from "../../services.tsx";
import { formatTime, PLAYER_MESSAGES, refusalMessage } from "./messages.ts";
import { AUTO_ADVANCE_SECONDS, autoAdvanceTarget, type NavigationReason, type PlayerNeighbor } from "./neighbors.ts";
import {
  CENTER_PLAY_BUTTON_SIZE,
  CONTROLS_AUTO_HIDE_MS,
  CONTROLS_BOTTOM_PADDING,
  CONTROLS_OVERLAY_PADDING_TOP,
  SEEK_BAR_TOOLBAR_OFFSET,
  SKIP_CONTROL_GAP,
  SKIP_CONTROL_WIDTH,
  centerPlayButtonFrame,
  fitVideoStage,
  nextControlsVisibleOnVideoTap,
  opticalCenterPlayButtonStyle,
  opticalCenterPlayGlyphStyle,
  opticalToolbarPlayGlyphStyle,
  posterResizeMode,
  resolveControlsVisible,
  resolveStageVideoSize,
  resolveVideoSurfaceFrame,
  shouldAutoHideControls,
  shouldShowPoster,
  skipControlHitSlop,
  toolbarControlHitSlop,
  type HitSlopInsets,
  type VideoDimensions,
} from "./playerLayout.ts";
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
  const window = useWindowDimensions();
  const [resources, setResources] = useState(!!props.startInResources);
  const [stageWidth, setStageWidth] = useState(window.width);
  const [surfaceSize, setSurfaceSize] = useState<VideoDimensions | null>(null);
  const [videoSize, setVideoSize] = useState<VideoDimensions | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [scrubbing, setScrubbing] = useState(false);
  const [controlsTouchNonce, setControlsTouchNonce] = useState(0);
  const [screenReaderEnabled, setScreenReaderEnabled] = useState(false);
  const [firstFrameRendered, setFirstFrameRendered] = useState(false);
  const [playbackStarted, setPlaybackStarted] = useState(false);
  const controlsOpacity = useRef(new Animated.Value(1)).current;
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
  const isStreamSource = source?.material.source === "stream";

  useEffect(() => {
    if (!isStreamSource) {
      setFirstFrameRendered(false);
      setPlaybackStarted(false);
    }
  }, [isStreamSource]);

  useEffect(() => {
    setVideoSize(null);
    setPlaybackStarted(false);
    setControlsVisible(true);
    setScrubbing(false);
  }, [source?.key]);

  useEffect(() => {
    if (model.playing) setPlaybackStarted(true);
  }, [model.playing]);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isScreenReaderEnabled()
      .then((enabled) => {
        if (active) setScreenReaderEnabled(enabled);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("screenReaderChanged", (enabled) => {
      setScreenReaderEnabled(enabled);
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  const stageVideoSize = resolveStageVideoSize({
    trackSize: videoSize,
    hasStreamSource: isStreamSource,
  });
  const stageLayout = fitVideoStage(stageWidth > 0 ? stageWidth : window.width, window.height, stageVideoSize);
  const isStreamReady = isStreamSource && phase.kind === "ready" && !upNext;
  const showPoster =
    isStreamSource &&
    shouldShowPoster({
      thumbnailUrl: source.material.thumbnailUrl,
      position: model.position,
      playing: model.playing,
      playbackStarted,
      firstFrameRendered,
    });

  useEffect(() => {
    if (!model.playing) {
      setControlsVisible(true);
    }
  }, [model.playing]);

  const showControls = resolveControlsVisible({
    isStreamReady,
    playing: model.playing,
    controlsVisible,
    screenReaderEnabled,
  });
  const autoHideActive = shouldAutoHideControls({
    isStreamReady,
    playing: model.playing,
    controlsVisible,
    scrubbing,
    screenReaderEnabled,
  });

  useEffect(() => {
    if (!autoHideActive) return;
    const timer = setTimeout(() => setControlsVisible(false), CONTROLS_AUTO_HIDE_MS);
    return () => clearTimeout(timer);
  }, [autoHideActive, controlsTouchNonce]);

  useEffect(() => {
    Animated.timing(controlsOpacity, {
      toValue: showControls ? 1 : 0,
      duration: showControls ? 160 : 240,
      useNativeDriver: true,
    }).start();
  }, [controlsOpacity, showControls]);

  const noteControlInteraction = () => {
    setControlsVisible(true);
    setControlsTouchNonce((n) => n + 1);
  };

  const handleVideoTap = () => {
    const next = nextControlsVisibleOnVideoTap(model.playing, controlsVisible);
    setControlsVisible(next);
    if (next) setControlsTouchNonce((n) => n + 1);
  };

  const videoFrame = resolveVideoSurfaceFrame(
    surfaceSize?.width ?? stageLayout.width,
    surfaceSize?.height ?? stageLayout.height,
    stageLayout,
  );
  const centerPlayRect =
    videoFrame.width > 0 && videoFrame.height > 0
      ? centerPlayButtonFrame(videoFrame, CENTER_PLAY_BUTTON_SIZE)
      : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View
        style={styles.stage}
        onLayout={(event) => {
          const nextWidth = event.nativeEvent.layout.width;
          if (nextWidth > 0 && nextWidth !== stageWidth) setStageWidth(nextWidth);
        }}
      >
        <View
          style={[styles.video, stageLayout.height > 0 ? { height: stageLayout.height } : styles.videoFallback]}
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            if (width <= 0 || height <= 0) return;
            setSurfaceSize((prev) =>
              prev && prev.width === width && prev.height === height ? prev : { width, height },
            );
          }}
        >
          {source?.material.source === "stream" ? (
            <>
              <StreamSurface
                model={model}
                source={source as typeof source & { material: StreamMaterial }}
                title={props.title}
                referer={props.youtubeOrigin}
                stageLayout={stageLayout}
                fullscreen={fullscreen}
                onVideoSize={(size) => setVideoSize(size)}
                onFirstFrameRender={() => setFirstFrameRendered(true)}
                onEnded={() => void ended()}
              />
              <Poster
                uri={source.material.thumbnailUrl}
                visible={showPoster}
                resizeMode={posterResizeMode(stageLayout)}
              />
            </>
          ) : null}
          {source?.material.source === "youtube" ? (
            <YouTubeSurface model={model} source={source as typeof source & { material: YouTubeMaterial }} origin={props.youtubeOrigin} onEnded={() => void ended()} />
          ) : null}
          {isStreamReady ? (
            <Pressable
              onPress={handleVideoTap}
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          {isStreamReady && !model.playing ? (
            centerPlayRect ? (
              <Pressable
                onPress={() => {
                  noteControlInteraction();
                  model.togglePlay();
                }}
                accessible={false}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={({ pressed }) => [
                  styles.centerPlayButton,
                  styles.centerPlayPositioned,
                  {
                    left: centerPlayRect.left,
                    top: centerPlayRect.top,
                    width: centerPlayRect.width,
                    height: centerPlayRect.height,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Icon name="play" size={26} color="#000000" style={CENTER_PLAY_GLYPH_OPTICAL_STYLE} />
              </Pressable>
            ) : (
              <View
                style={styles.centerPlayWrap}
                pointerEvents="box-none"
                accessible={false}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <Pressable
                  onPress={() => {
                    noteControlInteraction();
                    model.togglePlay();
                  }}
                  accessible={false}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={({ pressed }) => [styles.centerPlayButton, CENTER_PLAY_OPTICAL_STYLE, pressed && styles.pressed]}
                >
                  <Icon name="play" size={26} color="#000000" style={CENTER_PLAY_GLYPH_OPTICAL_STYLE} />
                </Pressable>
              </View>
            )
          ) : null}
          {isStreamReady ? (
            <Animated.View
              pointerEvents={showControls ? "box-none" : "none"}
              accessibilityElementsHidden={!showControls}
              importantForAccessibility={showControls ? "auto" : "no-hide-descendants"}
              style={[styles.controlsOverlay, { opacity: controlsOpacity }]}
            >
              <LinearGradient
                pointerEvents="none"
                accessible={false}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.48)", "rgba(0,0,0,0.8)"]}
                locations={[0, 0.42, 1]}
                style={StyleSheet.absoluteFill}
              />
              <View
                style={[
                  styles.controls,
                  {
                    paddingLeft: Math.max(LAYOUT.screenInset, insets.left),
                    paddingRight: Math.max(LAYOUT.screenInset, insets.right),
                  },
                ]}
              >
                <PlayerSeekBar
                  model={model}
                  duration={duration}
                  onScrubChange={(active) => {
                    setScrubbing(active);
                    if (!active) noteControlInteraction();
                  }}
                  onSeek={(seconds) => {
                    noteControlInteraction();
                    model.seekTo(seconds);
                  }}
                />
                <View style={styles.controlRow}>
                  <Pressable
                    onPress={() => {
                      noteControlInteraction();
                      model.togglePlay();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={model.playing ? PLAYER_MESSAGES.pause : model.finished ? PLAYER_MESSAGES.replay : PLAYER_MESSAGES.play}
                    hitSlop={{ top: 0, bottom: 0, left: 4, right: 4 }}
                    style={({ pressed }) => [styles.playButton, pressed && styles.pressed]}
                  >
                    <Icon name={model.playing ? "pause" : "play"} size={24} color="#FFFFFF" style={model.playing ? undefined : TOOLBAR_PLAY_GLYPH_OPTICAL_STYLE} />
                  </Pressable>
                  <View style={styles.skipGroup}>
                    <ControlButton
                      icon="go-backward-10-sec"
                      label={PLAYER_MESSAGES.back10}
                      compact
                      iconSize={20}
                      hitSlop={SKIP_BACKWARD_HIT_SLOP}
                      onPress={() => {
                        noteControlInteraction();
                        model.skip(-10);
                      }}
                    />
                    <ControlButton
                      icon="go-forward-10-sec"
                      label={PLAYER_MESSAGES.forward10}
                      compact
                      iconSize={20}
                      hitSlop={SKIP_FORWARD_HIT_SLOP}
                      onPress={() => {
                        noteControlInteraction();
                        model.skip(10);
                      }}
                    />
                  </View>
                  <PlayerTimestamp model={model} duration={duration} />
                  <View style={styles.spacer} />
                  <Pressable
                    onPress={() => {
                      noteControlInteraction();
                      model.cycleSpeed();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${PLAYER_MESSAGES.speed} ${speedLabel(model.speed)}`}
                    hitSlop={TOOLBAR_CONTROL_HIT_SLOP}
                    style={({ pressed }) => [styles.speed, pressed && styles.pressed]}
                  >
                    <Text variant="label" style={styles.light}>
                      {speedLabel(model.speed)}
                    </Text>
                  </Pressable>
                  <ControlButton
                    icon="full-screen"
                    label={PLAYER_MESSAGES.fullscreen}
                    compact
                    hitSlop={TOOLBAR_CONTROL_HIT_SLOP}
                    onPress={() => {
                      noteControlInteraction();
                      fullscreen.current?.enter();
                    }}
                  />
                </View>
              </View>
            </Animated.View>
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
              const edraGreen = colors.scheme === "dark" ? "#026630" : "#008236";
              return <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected }}
                onPress={() => setResources(label === "Resources")}
                style={[styles.tab, { borderBottomColor: selected ? edraGreen : "transparent" }]}>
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

function PlayerSeekBar({
  model,
  duration,
  onScrubChange,
  onSeek,
}: {
  model: PlayerModel;
  duration: number | null;
  onScrubChange: (active: boolean) => void;
  onSeek: (seconds: number) => void;
}) {
  const position = useSyncExternalStore(model.subscribePosition, () => model.position);
  return <SeekBar position={position} duration={duration} onScrubChange={onScrubChange} onSeek={onSeek} />;
}

function PlayerTimestamp({ model, duration }: { model: PlayerModel; duration: number | null }) {
  const position = useSyncExternalStore(model.subscribePosition, () => model.position);
  return (
    <Text variant="caption" style={styles.time} accessibilityElementsHidden importantForAccessibility="no">
      {`${formatTime(position)} / ${formatTime(duration)}`}
    </Text>
  );
}

function Poster({
  uri,
  visible,
  resizeMode,
}: {
  uri: string;
  visible: boolean;
  resizeMode: "contain" | "cover";
}) {
  if (!visible) return null;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      <Image
        source={{ uri }}
        style={StyleSheet.absoluteFill}
        resizeMode={resizeMode}
        accessible={false}
      />
    </View>
  );
}

function ControlButton({
  icon,
  label,
  compact = false,
  iconSize = 24,
  hitSlop,
  onPress,
}: {
  icon: IconName;
  label: string;
  compact?: boolean;
  iconSize?: number;
  hitSlop?: HitSlopInsets | number;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={hitSlop ?? TOOLBAR_CONTROL_HIT_SLOP}
      style={({ pressed }) => [compact ? styles.skipControl : styles.control, pressed && styles.pressed]}
    >
      <Icon name={icon} size={iconSize} color="#FFFFFF" />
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
      {action && onAction ? <Button label={action} variant="banner" size="sm" style={styles.stageAction} onPress={onAction} /> : null}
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

const CENTER_PLAY_OPTICAL_STYLE = opticalCenterPlayButtonStyle();
const CENTER_PLAY_GLYPH_OPTICAL_STYLE = opticalCenterPlayGlyphStyle();
const TOOLBAR_PLAY_GLYPH_OPTICAL_STYLE = opticalToolbarPlayGlyphStyle();
const SKIP_BACKWARD_HIT_SLOP = skipControlHitSlop("backward", {
  outerGap: SPACING.xs,
  minTapTarget: LAYOUT.minTapTarget,
});
const SKIP_FORWARD_HIT_SLOP = skipControlHitSlop("forward", {
  outerGap: SPACING.xs,
  minTapTarget: LAYOUT.minTapTarget,
});
const TOOLBAR_CONTROL_HIT_SLOP = toolbarControlHitSlop({
  controlWidth: LAYOUT.minTapTarget,
  controlHeight: LAYOUT.minTapTarget,
  minTapTarget: LAYOUT.minTapTarget,
});

const styles = StyleSheet.create({
  root: { flex: 1 },
  stage: { width: "100%", backgroundColor: "#000000" },
  video: { width: "100%", backgroundColor: "#000000", overflow: "hidden" },
  videoFallback: { aspectRatio: 16 / 9 },
  centerPlayWrap: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
  centerPlayPositioned: {
    position: "absolute",
  },
  centerPlayButton: {
    width: CENTER_PLAY_BUTTON_SIZE,
    height: CENTER_PLAY_BUTTON_SIZE,
    borderRadius: CENTER_PLAY_BUTTON_SIZE / 2,
    backgroundColor: "rgba(255,255,255,0.92)",
    alignItems: "center",
    justifyContent: "center",
  },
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
  stageAction: { alignSelf: "center", minHeight: 34, paddingHorizontal: SPACING.md, marginTop: SPACING.xxs },
  controlsOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: CONTROLS_OVERLAY_PADDING_TOP,
  },
  controls: { width: "100%", paddingBottom: CONTROLS_BOTTOM_PADDING },
  controlRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    marginTop: SEEK_BAR_TOOLBAR_OFFSET,
    columnGap: SPACING.xs,
    rowGap: SPACING.xxs,
  },
  skipGroup: { flexDirection: "row", alignItems: "center", gap: SKIP_CONTROL_GAP, marginLeft: -6 },
  playButton: { width: SKIP_CONTROL_WIDTH, height: LAYOUT.minTapTarget, alignItems: "center", justifyContent: "center" },
  control: { width: LAYOUT.minTapTarget, height: LAYOUT.minTapTarget, alignItems: "center", justifyContent: "center" },
  skipControl: { width: SKIP_CONTROL_WIDTH, height: LAYOUT.minTapTarget, alignItems: "center", justifyContent: "center" },
  speed: { minWidth: SKIP_CONTROL_WIDTH, height: LAYOUT.minTapTarget, paddingHorizontal: 4, marginRight: -6, alignItems: "center", justifyContent: "center" },
  time: { color: "#FFFFFF", fontVariant: ["tabular-nums"], flexShrink: 1 },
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
