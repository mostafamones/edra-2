import { useEffect, useRef, useState, type RefObject } from "react";
import { StyleSheet } from "react-native";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";

import type { StreamMaterial } from "../../api/studentPlayback.ts";
import type { PlayerModel, PlayerSource, PlayerSurface } from "./playerModel.ts";

export type FullscreenHandle = { enter: () => void };

type Props = {
  model: PlayerModel;
  source: PlayerSource & { material: StreamMaterial };
  title: string;
  fullscreen: RefObject<FullscreenHandle | null>;
  onEnded: () => void;
};

/**
 * The signed HLS stream in `expo-video` (AVPlayer on iOS, Media3 ExoPlayer on Android). Inline without native
 * controls (the player draws its own); native fullscreen shows the platform controls. No background
 * playback, Picture in Picture, Now Playing notification or external playback, so a signed URL never leaves
 * the visible player. A new `source.key` replaces the item and resumes at `startAt`.
 */
export function StreamSurface({ model, source, title, fullscreen, onEnded }: Props) {
  const player = useVideoPlayer(null, (created) => {
    created.timeUpdateEventInterval = 0.5;
    created.staysActiveInBackground = false;
    created.showNowPlayingNotification = false;
    created.allowsExternalPlayback = false;
    created.keepScreenOnWhilePlaying = true;
    created.loop = false;
  });
  const [nativeControls, setNativeControls] = useState(false);
  const view = useRef<VideoView>(null);
  /** Start position and autoplay for the source being loaded, applied once it can play. */
  const pending = useRef<PendingStart | null>(null);
  /** The key whose `replaceAsync` resolved: status events before that belong to the previous item. */
  const loadedKey = useRef<number | null>(null);
  const keyRef = useRef(source.key);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;

  useEffect(() => {
    fullscreen.current = { enter: () => setNativeControls(true) };
    return () => {
      fullscreen.current = null;
    };
  }, [fullscreen]);

  // AVPlayer inherits the inline control setting when presenting fullscreen, including its exit button.
  useEffect(() => {
    if (!nativeControls) return;
    const frame = requestAnimationFrame(() => {
      void view.current?.enterFullscreen().catch(() => setNativeControls(false));
    });
    return () => cancelAnimationFrame(frame);
  }, [nativeControls]);

  useEffect(() => {
    const surface: PlayerSurface = {
      play: () => player.play(),
      pause: () => player.pause(),
      seekTo: (seconds) => {
        player.currentTime = seconds;
      },
      setRate: (rate) => {
        // AVPlayer can start playback when a nonzero rate is assigned.
        const wasPlaying = player.playing;
        player.playbackRate = rate;
        if (!wasPlaying) player.pause();
      },
    };
    model.attach(surface);
    const subscriptions = [
      player.addListener("timeUpdate", ({ currentTime }) => model.timeUpdate(currentTime, player.playing)),
      player.addListener("playingChange", ({ isPlaying }) => model.playingChanged(isPlaying)),
      player.addListener("sourceLoad", ({ duration }) => model.durationKnown(duration)),
      player.addListener("playToEnd", () => onEndedRef.current()),
      player.addListener("statusChange", ({ status }) => {
        // Until the current item finished loading, a status is the previous item's (its errors and readiness
        // are not this one's); the load's own rejection reports a failure to load.
        if (loadedKey.current !== keyRef.current) return;
        if (status === "error") {
          pending.current = null;
          model.playbackError(keyRef.current);
        } else if (status === "readyToPlay") startWhenReady(player, model, pending, loadedKey.current);
      }),
    ];
    return () => {
      for (const subscription of subscriptions) subscription.remove();
      model.detach(surface);
    };
  }, [player, model]);

  useEffect(() => {
    let current = true;
    const key = source.key;
    keyRef.current = key;
    loadedKey.current = null;
    pending.current = { key, startAt: source.startAt, autoplay: source.autoplay };
    player
      .replaceAsync({ uri: source.material.streamUrl, contentType: "hls", metadata: { title } })
      .then(() => {
        if (!current) return;
        loadedKey.current = key;
        if (player.status === "error") model.playbackError(key);
        else if (player.status === "readyToPlay") startWhenReady(player, model, pending, key);
      })
      .catch(() => {
        if (current) model.playbackError(key);
      });
    return () => {
      current = false;
    };
    // Only a new key reloads; the material object is replaced together with it.
  }, [player, source.key]);

  return (
    <VideoView
      ref={view}
      player={player}
      style={StyleSheet.absoluteFill}
      nativeControls={nativeControls}
      onFullscreenExit={() => setNativeControls(false)}
      contentFit="contain"
      allowsPictureInPicture={false}
      startsPictureInPictureAutomatically={false}
      fullscreenOptions={{ enable: true }}
      accessible={false}
      importantForAccessibility={nativeControls ? "auto" : "no-hide-descendants"}
    />
  );
}

type PendingStart = { key: number; startAt: number; autoplay: boolean };

/** Applies the start position, speed and autoplay of the loaded item once, then lets samples count. */
function startWhenReady(player: VideoPlayer, model: PlayerModel, pending: RefObject<PendingStart | null>, key: number | null) {
  const next = pending.current;
  if (!next || next.key !== key) return;
  pending.current = null;
  if (next.startAt > 0) player.currentTime = next.startAt;
  player.playbackRate = model.speed;
  model.sourceReady(next.key);
  if (next.autoplay) player.play();
  else player.pause();
}
