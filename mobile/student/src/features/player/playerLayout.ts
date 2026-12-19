export const DEFAULT_VIDEO_ASPECT = 16 / 9;
export const MAX_VIDEO_HEIGHT_RATIO = 0.55;
export const MIN_VIDEO_HEIGHT = 160;
export const CONTROLS_AUTO_HIDE_MS = 3500;
export const CENTER_PLAY_BUTTON_SIZE = 56;
/** Subtle left offset from mathematical center so centered player play buttons feel optically balanced. */
export const CENTER_PLAY_OPTICAL_OFFSET_X = -6;
/** Subtle right nudge for the play triangle inside the centered play button without fighting the button's left optical offset. */
export const CENTER_PLAY_GLYPH_OPTICAL_OFFSET_X = 1;
/** Subtle left optical glyph translation for the toolbar play triangle inside its circular button. */
export const TOOLBAR_PLAY_GLYPH_OPTICAL_OFFSET_X = -0.5;
export const CONTROLS_OVERLAY_PADDING_TOP = 20;
export const CONTROLS_BOTTOM_PADDING = 6;
export const SEEK_BAR_HIT_HEIGHT = 24;
/** Vertical center of the seek track/thumb inside the hit box, keeping visual spacing tight to the toolbar without overlapping it. */
export const SEEK_BAR_TRACK_CENTER_Y = 14;
export const SEEK_BAR_TOOLBAR_OFFSET = 0;
export const SKIP_CONTROL_WIDTH = 36;
export const SKIP_CONTROL_GAP = 2;
export const SKIP_CONTROL_OUTER_GAP = 8;
export const TOOLBAR_CONTROL_GAP = 8;
export const MIN_TAP_TARGET = 44;

export type VideoDimensions = Readonly<{
  width: number;
  height: number;
}>;

export type VideoStageLayout = Readonly<{
  width: number;
  height: number;
  aspectRatio: number;
  clamped: boolean;
}>;

export type VideoFrameRect = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

export type StageInsets = Readonly<{
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}>;

export type ControlsVisibilityInput = Readonly<{
  isStreamReady: boolean;
  playing: boolean;
  controlsVisible: boolean;
  scrubbing?: boolean;
  screenReaderEnabled?: boolean;
}>;

export type PosterVisibilityInput = Readonly<{
  thumbnailUrl: string | null | undefined;
  position: number;
  playing: boolean;
  playbackStarted: boolean;
  firstFrameRendered: boolean;
}>;

export type HitSlopInsets = Readonly<{
  top: number;
  bottom: number;
  left: number;
  right: number;
}>;

/** Validates natural video dimensions from a media track or poster image. */
export function normalizeVideoSize(size: Partial<VideoDimensions> | null | undefined): VideoDimensions | null {
  if (!size) return null;
  const { width, height } = size;
  if (typeof width !== "number" || typeof height !== "number") return null;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  return { width, height };
}

const LOW_RES_HLS_MAX_WIDTH = 640;
const MACROBLOCK_ROUNDING_TOLERANCE_PX = 16;
const NEAR_16_9_ASPECT_TOLERANCE = 0.03;

/**
 * Low-resolution HLS ABR rungs (such as 320x184, 320x192, 480x272 or 640x368) are often
 * macroblock-rounded from 16:9 to multiples of 8/16px. Using them as the inline stage size
 * causes a 226/228/231pt height wobble before higher-resolution stable tracks arrive.
 */
export function isLowResRoundedHlsTrack(size: VideoDimensions): boolean {
  if (size.width > LOW_RES_HLS_MAX_WIDTH) return false;
  const exact16x9Height = size.width / DEFAULT_VIDEO_ASPECT;
  const diff = Math.abs(size.height - exact16x9Height);
  return diff > 0 && diff <= MACROBLOCK_ROUNDING_TOLERANCE_PX;
}

/**
 * Whether a video's aspect ratio is within 3% of 16:9 — covering macroblock-rounded HLS variants
 * at any resolution (such as 848x480, 854x480, 960x544, 1920x1088, 480x272, 640x368 and 320x184)
 * while excluding deliberate non-16:9 formats (such as 1.85:1, 16:10, 4:3, 1:1 and portrait).
 */
export function isNear16x9(size: VideoDimensions): boolean {
  const aspect = size.width / size.height;
  return Math.abs(aspect - DEFAULT_VIDEO_ASPECT) / DEFAULT_VIDEO_ASPECT <= NEAR_16_9_ASPECT_TOLERANCE;
}

/**
 * Whether a track is a macroblock-rounded or near-16:9 HLS variant whose dimensions deviate
 * slightly from exact 16:9 (such as 320x184, 320x192, 480x272, 640x368, 848x480, 960x544 or
 * 1920x1088).
 */
export function isRounded16x9HlsTrack(size: VideoDimensions): boolean {
  const isExact16x9 = Math.abs(size.width / size.height - DEFAULT_VIDEO_ASPECT) < 1e-6;
  if (isExact16x9) return false;
  return isNear16x9(size) || isLowResRoundedHlsTrack(size);
}

/**
 * Resolves the video dimensions to size the stage before and during playback.
 * Ignores macroblock-rounded / near-16:9 HLS variants (such as 320x184, 480x272, 848x480 or
 * 1920x1088) so they do not wobble the inline stage away from the 16:9 fallback before real
 * stable track dimensions are known. Prefers a stable active track when known; otherwise selects
 * the highest-resolution stable available track.
 */
export function pickVideoTrackSize(
  activeSize: Partial<VideoDimensions> | null | undefined,
  availableSizes: readonly (Partial<VideoDimensions> | null | undefined)[] = [],
): VideoDimensions | null {
  const active = normalizeVideoSize(activeSize);
  if (active && !isRounded16x9HlsTrack(active)) return active;
  let best: VideoDimensions | null = null;
  let bestArea = 0;
  for (const candidate of availableSizes) {
    const valid = normalizeVideoSize(candidate);
    if (!valid || isRounded16x9HlsTrack(valid)) continue;
    const area = valid.width * valid.height;
    if (area > bestArea) {
      best = valid;
      bestArea = area;
    }
  }
  return best;
}

/**
 * Resolves the video dimensions used for stage layout.
 * When a stream source is present, poster image dimensions and macroblock-rounded / near-16:9
 * HLS tracks (such as 320x184 or 848x480) are ignored so the stage stays at the stable 16:9
 * fallback unless a deliberate non-16:9 or exact 16:9 track is present.
 */
export function resolveStageVideoSize(
  options: Readonly<{
    trackSize: Partial<VideoDimensions> | null | undefined;
    posterSize?: Partial<VideoDimensions> | null | undefined;
    hasStreamSource: boolean;
  }>,
): VideoDimensions | null {
  const track = normalizeVideoSize(options.trackSize);
  if (track && !(options.hasStreamSource && isRounded16x9HlsTrack(track))) return track;
  if (options.hasStreamSource) return null;
  return normalizeVideoSize(options.posterSize);
}

/**
 * When the stage is sized to the video's natural aspect ratio (`!clamped`), cover fills the
 * full width edge-to-edge so minor poster/stream aspect differences never leave sidebars
 * before first play. Tall clamped videos stay `contain` to preserve aspect fit without clipping.
 */
export function posterResizeMode(layout: VideoStageLayout): "contain" | "cover" {
  return layout.clamped ? "contain" : "cover";
}

/**
 * Mirrors `posterResizeMode` for inline video playback so low-resolution macroblock-rounded HLS
 * variants (such as 320x184) fill unclamped stages without sidebars, while clamped tall videos and
 * fullscreen stay `contain` to preserve aspect fit without clipping.
 */
export function streamContentFit(layout: VideoStageLayout, fullscreen: boolean): "contain" | "cover" {
  return fullscreen || layout.clamped ? "contain" : "cover";
}

/**
 * Fits the inline video surface to the full available width at its natural aspect ratio (defaulting
 * to 16:9 until media dimensions arrive, and normalizing near-16:9 dimensions such as 848x480 to
 * exact 16:9), while clamping height to a bounded share of the viewport so tall videos and
 * controls never overflow the screen.
 */
export function fitVideoStage(
  containerWidth: number,
  viewportHeight: number,
  videoSize: VideoDimensions | null,
): VideoStageLayout {
  const validSize = normalizeVideoSize(videoSize);
  const aspectRatio =
    validSize && !isNear16x9(validSize) ? validSize.width / validSize.height : DEFAULT_VIDEO_ASPECT;
  const width = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 0;
  if (width === 0) {
    return { width: 0, height: 0, aspectRatio, clamped: false };
  }
  const idealHeight = width / aspectRatio;
  const maxHeight =
    Number.isFinite(viewportHeight) && viewportHeight > 0
      ? Math.max(MIN_VIDEO_HEIGHT, Math.floor(viewportHeight * MAX_VIDEO_HEIGHT_RATIO))
      : idealHeight;
  const clamped = idealHeight > maxHeight;
  return {
    width,
    height: Math.round(clamped ? maxHeight : idealHeight),
    aspectRatio,
    clamped,
  };
}

function clampInset(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Resolves the actual rendered video surface frame inside the stage container, accounting for
 * stage/overlay insets and whether the video fills (`cover`) or aspect-fits (`contain`) the box.
 */
export function resolveVideoSurfaceFrame(
  surfaceWidth: number,
  surfaceHeight: number,
  stageLayout: VideoStageLayout,
  insets: StageInsets = {},
): VideoFrameRect {
  const totalWidth = Number.isFinite(surfaceWidth) && surfaceWidth > 0 ? surfaceWidth : stageLayout.width;
  const totalHeight = Number.isFinite(surfaceHeight) && surfaceHeight > 0 ? surfaceHeight : stageLayout.height;
  const left = clampInset(insets.left);
  const right = clampInset(insets.right);
  const top = clampInset(insets.top);
  const bottom = clampInset(insets.bottom);
  const innerWidth = Math.max(0, totalWidth - left - right);
  const innerHeight = Math.max(0, totalHeight - top - bottom);

  if (innerWidth === 0 || innerHeight === 0) {
    return { x: left, y: top, width: 0, height: 0 };
  }

  if (!stageLayout.clamped) {
    return { x: left, y: top, width: innerWidth, height: innerHeight };
  }

  const aspect = Number.isFinite(stageLayout.aspectRatio) && stageLayout.aspectRatio > 0 ? stageLayout.aspectRatio : DEFAULT_VIDEO_ASPECT;
  if (innerWidth / innerHeight > aspect) {
    const height = innerHeight;
    const width = height * aspect;
    return {
      x: left + (innerWidth - width) / 2,
      y: top,
      width,
      height,
    };
  }
  const width = innerWidth;
  const height = width / aspect;
  return {
    x: left,
    y: top + (innerHeight - height) / 2,
    width,
    height,
  };
}

/** Shared optical-center transform for centered player play buttons when rendered without a measured frame rect. */
export function opticalCenterPlayButtonStyle(
  opticalOffsetX: number = CENTER_PLAY_OPTICAL_OFFSET_X,
): { transform: [{ translateX: number }] } {
  return {
    transform: [{ translateX: opticalOffsetX }],
  };
}

/** Shared optical-center transform for the play glyph inside the centered player play button. */
export function opticalCenterPlayGlyphStyle(
  opticalOffsetX: number = CENTER_PLAY_GLYPH_OPTICAL_OFFSET_X,
): { transform: [{ translateX: number }] } {
  return {
    transform: [{ translateX: opticalOffsetX }],
  };
}

/** Shared optical-center transform for the play glyph inside the toolbar play button. */
export function opticalToolbarPlayGlyphStyle(
  opticalOffsetX: number = TOOLBAR_PLAY_GLYPH_OPTICAL_OFFSET_X,
): { transform: [{ translateX: number }] } {
  return {
    transform: [{ translateX: opticalOffsetX }],
  };
}

/**
 * Computes the optically centered frame for a circular play button on the rendered video surface.
 * Applies a subtle consistent left offset (`CENTER_PLAY_OPTICAL_OFFSET_X`) from mathematical center.
 */
export function centerPlayButtonFrame(
  videoFrame: VideoFrameRect,
  buttonSize: number = CENTER_PLAY_BUTTON_SIZE,
  opticalOffsetX: number = CENTER_PLAY_OPTICAL_OFFSET_X,
): Readonly<{ left: number; top: number; width: number; height: number }> {
  return {
    left: videoFrame.x + (videoFrame.width - buttonSize) / 2 + opticalOffsetX,
    top: videoFrame.y + (videoFrame.height - buttonSize) / 2,
    width: buttonSize,
    height: buttonSize,
  };
}

/** Whether the overlaid stream controls should currently be visible. */
export function resolveControlsVisible({
  isStreamReady,
  playing,
  controlsVisible,
  screenReaderEnabled = false,
}: ControlsVisibilityInput): boolean {
  if (!isStreamReady) return false;
  if (!playing || screenReaderEnabled) return true;
  return controlsVisible;
}

/** Whether the auto-hide timer should run to dismiss overlaid controls during playback. */
export function shouldAutoHideControls({
  isStreamReady,
  playing,
  controlsVisible,
  scrubbing = false,
  screenReaderEnabled = false,
}: ControlsVisibilityInput): boolean {
  return isStreamReady && playing && controlsVisible && !scrubbing && !screenReaderEnabled;
}

/** Next controls visibility state when the student taps the video surface. */
export function nextControlsVisibleOnVideoTap(playing: boolean, controlsVisible: boolean): boolean {
  return playing ? !controlsVisible : true;
}

/**
 * Whether the stream poster overlay should remain visible above the video surface.
 * Shown at 0:00 until playback has started and a playable frame is rendered (or playback
 * advances past 0:00). `expo-video`'s `onFirstFrameRender` can fire immediately for a
 * paused frame via `isReadyForDisplay`, so `firstFrameRendered` alone must not hide the
 * poster at 0:00. Always hidden for resumed playback (`position > 0`).
 */
export function shouldShowPoster({
  thumbnailUrl,
  position,
  playing,
  playbackStarted,
  firstFrameRendered,
}: PosterVisibilityInput): boolean {
  if (!thumbnailUrl || thumbnailUrl.trim().length === 0) return false;
  if (Number.isFinite(position) && position > 0) return false;
  const hasPlaybackStarted = playing || playbackStarted;
  return !(hasPlaybackStarted && firstFrameRendered);
}

/**
 * Computes non-overlapping hitSlop for toolbar controls (such as Speed and Full screen).
 * Full-sized (`>= MIN_TAP_TARGET`) controls sit directly below `SeekBar` with zero vertical
 * offset and an 8pt horizontal gap, so they need zero slop to avoid overlapping `SeekBar`
 * or adjacent controls while preserving 44pt accessible targets.
 */
export function toolbarControlHitSlop(
  options: Readonly<{
    controlWidth?: number;
    controlHeight?: number;
    minTapTarget?: number;
  }> = {},
): HitSlopInsets {
  const controlWidth = options.controlWidth ?? MIN_TAP_TARGET;
  const controlHeight = options.controlHeight ?? MIN_TAP_TARGET;
  const minTapTarget = options.minTapTarget ?? MIN_TAP_TARGET;
  const horizontal = Math.max(0, Math.ceil((minTapTarget - controlWidth) / 2));
  const vertical = Math.max(0, Math.ceil((minTapTarget - controlHeight) / 2));
  return { top: vertical, bottom: vertical, left: horizontal, right: horizontal };
}

/**
 * Computes non-overlapping hitSlop for the compact `-10` / `+10` skip buttons.
 * Splits the inner gap evenly (`<= floor(innerGap / 2)` each) and expands outward within
 * the available outer clearance so each button reaches `minTapTarget` (44pt) where possible
 * without overlapping its sibling or adjacent controls.
 */
export function skipControlHitSlop(
  side: "backward" | "forward",
  options: Readonly<{
    controlWidth?: number;
    innerGap?: number;
    outerGap?: number;
    minTapTarget?: number;
  }> = {},
): HitSlopInsets {
  const controlWidth = options.controlWidth ?? SKIP_CONTROL_WIDTH;
  const innerGap = options.innerGap ?? SKIP_CONTROL_GAP;
  const outerGap = options.outerGap ?? SKIP_CONTROL_OUTER_GAP;
  const minTapTarget = options.minTapTarget ?? MIN_TAP_TARGET;

  const deficit = Math.max(0, minTapTarget - controlWidth);
  const inner = Math.min(deficit, Math.max(0, Math.floor(innerGap / 2)));
  const maxOuter = Math.max(0, outerGap - 1);
  const outer = Math.min(Math.max(0, deficit - inner), maxOuter);

  return side === "backward"
    ? { top: 0, bottom: 0, left: outer, right: inner }
    : { top: 0, bottom: 0, left: inner, right: outer };
}
