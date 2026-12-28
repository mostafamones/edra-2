import { useEffect, useRef, useState, type RefObject } from "react";
import { StyleSheet } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";

import type { StreamMaterial } from "../../api/studentPlayback.ts";
import { normalizeVideoSize, pickVideoTrackSize, streamContentFit, type VideoDimensions, type VideoStageLayout } from "./playerLayout.ts";
import type { PlayerModel, PlayerSource } from "./playerModel.ts";
import { createStreamSurfaceController, type PendingStreamStart, type StreamSurfaceController } from "./streamControl.ts";

export type FullscreenHandle = { enter: () => void };

type Props = {
  model: PlayerModel;
  source: PlayerSource & { material: StreamMaterial };
  title: string;
  referer?: string;
  stageLayout: VideoStageLayout;
  fullscreen: RefObject<FullscreenHandle | null>;
  onVideoSize?: (size: VideoDimensions) => void;
  onFirstFrameRender?: () => void;
  onEnded: () => void;
};

/**
 * The signed HLS stream in `expo-video` (AVPlayer on iOS, Media3 ExoPlayer on Android). Inline without native
 * controls (the player draws its own); native fullscreen shows the platform controls. No background
 * playback, Picture in Picture, Now Playing notification or external playback, so a signed URL never leaves
 * the visible player. A new `source.key` replaces the item and resumes at `startAt`.
 */
export function StreamSurface({ model, source, title, referer, stageLayout, fullscreen, onVideoSize, onFirstFrameRender, onEnded }: Props) {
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
  const pending = useRef<PendingStreamStart | null>(null);
  const controllerRef = useRef<StreamSurfaceController | null>(null);
  /** The key whose `replaceAsync` resolved: status events before that belong to the previous item. */
  const loadedKey = useRef<number | null>(null);
  const keyRef = useRef(source.key);
  const onVideoSizeRef = useRef(onVideoSize);
  onVideoSizeRef.current = onVideoSize;
  const onFirstFrameRenderRef = useRef(onFirstFrameRender);
  onFirstFrameRenderRef.current = onFirstFrameRender;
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
    const controller = createStreamSurfaceController(player, model);
    controllerRef.current = controller;
    model.attach(controller.surface);
    const reportVideoSize = (size: Partial<VideoDimensions> | null | undefined) => {
      const valid = normalizeVideoSize(size);
      if (valid) onVideoSizeRef.current?.(valid);
    };
    const subscriptions = [
      player.addListener("timeUpdate", ({ currentTime }) => model.timeUpdate(currentTime, player.playing)),
      player.addListener("playingChange", ({ isPlaying }) => controller.handlePlayingChange(isPlaying)),
      player.addListener("sourceLoad", ({ duration, availableVideoTracks }) => {
        model.durationKnown(duration);
        const trackSize = pickVideoTrackSize(
          player.videoTrack?.size,
          availableVideoTracks.map((track) => track.size),
        );
        reportVideoSize(trackSize);
      }),
      player.addListener("videoTrackChange", ({ videoTrack }) => {
        const trackSize = pickVideoTrackSize(
          videoTrack?.size,
          player.availableVideoTracks.map((track) => track.size),
        );
        reportVideoSize(trackSize);
      }),
      player.addListener("playToEnd", () => onEndedRef.current()),
      player.addListener("statusChange", ({ status }) => {
        // Until the current item finished loading, a status is the previous item's (its errors and readiness
        // are not this one's); the load's own rejection reports a failure to load.
        if (loadedKey.current !== keyRef.current) return;
        if (status === "error") {
          pending.current = null;
          model.playbackError(keyRef.current);
        } else if (status === "readyToPlay") {
          reportVideoSize(
            pickVideoTrackSize(
              player.videoTrack?.size,
              player.availableVideoTracks.map((track) => track.size),
            ),
          );
          if (controller.applyPendingStart(pending.current, loadedKey.current)) {
            pending.current = null;
          }
        }
      }),
    ];
    return () => {
      for (const subscription of subscriptions) subscription.remove();
      if (controllerRef.current === controller) controllerRef.current = null;
      model.detach(controller.surface);
    };
  }, [player, model]);

  useEffect(() => {
    let current = true;
    const key = source.key;
    keyRef.current = key;
    loadedKey.current = null;
    pending.current = { key, startAt: source.startAt, autoplay: source.autoplay };
    player
      .replaceAsync({
        uri: source.material.streamUrl,
        contentType: "hls",
        metadata: { title },
        ...(referer ? { headers: { Referer: referer.endsWith("/") ? referer : `${referer}/` } } : {}),
      })
      .then(() => {
        if (!current) return;
        loadedKey.current = key;
        if (player.status === "error") model.playbackError(key);
        else if (player.status === "readyToPlay") {
          const trackSize = pickVideoTrackSize(
            player.videoTrack?.size,
            player.availableVideoTracks.map((track) => track.size),
          );
          if (trackSize) onVideoSizeRef.current?.(trackSize);
          if (controllerRef.current?.applyPendingStart(pending.current, key)) {
            pending.current = null;
          }
        }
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
      onFullscreenEnter={() => setNativeControls(true)}
      onFullscreenExit={() => setNativeControls(false)}
      onFirstFrameRender={() => onFirstFrameRenderRef.current?.()}
      contentFit={streamContentFit(stageLayout, nativeControls)}
      allowsPictureInPicture={false}
      startsPictureInPictureAutomatically={false}
      fullscreenOptions={{ enable: true }}
      accessible={false}
      importantForAccessibility={nativeControls ? "auto" : "no-hide-descendants"}
    />
  );
}
