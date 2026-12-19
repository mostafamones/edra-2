import type { PlayerSurface } from "./playerModel.ts";

/** Minimal subset of `expo-video`'s `VideoPlayer` needed for playback and rate coordination. */
export interface StreamPlayerLike {
  readonly playing: boolean;
  playbackRate: number;
  currentTime: number;
  play(): void;
  pause(): void;
}

/** Minimal subset of `PlayerModel` needed by `StreamSurface`. */
export interface StreamModelLike {
  readonly playing: boolean;
  readonly speed: number;
  sourceReady(key: number): void;
  playingChanged(playing: boolean): void;
}

export type PendingStreamStart = Readonly<{
  key: number;
  startAt: number;
  autoplay: boolean;
}>;

export interface StreamSurfaceController {
  readonly surface: PlayerSurface;
  /** Applies the start position, speed and autoplay of the loaded item once, then lets samples count. */
  applyPendingStart(pending: PendingStreamStart | null, loadedKey: number | null): boolean;
  /** Handles native `playingChange` events and flushes any deferred speed once playback starts. */
  handlePlayingChange(isPlaying: boolean): void;
}

/**
 * Coordinates `PlayerModel` commands and `expo-video` startup without triggering iOS `AVPlayer`
 * playback during paused setup. On iOS, assigning `player.playbackRate` sets `AVPlayer.rate`,
 * which starts playback and emits `playingChange(true)` even if `pause()` is called immediately
 * afterward. Rate changes while paused are therefore deferred until playback actually starts.
 */
export function createStreamSurfaceController(
  player: StreamPlayerLike,
  model: StreamModelLike,
): StreamSurfaceController {
  let desiredRate = model.speed;
  let ratePending = false;

  const applyRateForActivePlayback = (rate: number) => {
    ratePending = false;
    if (player.playbackRate !== rate) {
      player.playbackRate = rate;
    }
  };

  const surface: PlayerSurface = {
    play: () => {
      player.play();
      applyRateForActivePlayback(desiredRate);
    },
    pause: () => {
      player.pause();
    },
    seekTo: (seconds) => {
      player.currentTime = seconds;
    },
    setRate: (rate) => {
      desiredRate = rate;
      if (model.playing && player.playing) {
        applyRateForActivePlayback(rate);
      } else {
        ratePending = true;
      }
    },
  };

  return {
    surface,
    applyPendingStart(pending, loadedKey) {
      if (!pending || pending.key !== loadedKey) return false;
      if (pending.startAt > 0) player.currentTime = pending.startAt;
      desiredRate = model.speed;
      model.sourceReady(pending.key);
      if (pending.autoplay) {
        player.play();
        applyRateForActivePlayback(desiredRate);
      } else {
        ratePending = true;
        player.pause();
      }
      return true;
    },
    handlePlayingChange(isPlaying) {
      if (isPlaying && ratePending) {
        applyRateForActivePlayback(desiredRate);
      }
      model.playingChanged(isPlaying);
    },
  };
}
