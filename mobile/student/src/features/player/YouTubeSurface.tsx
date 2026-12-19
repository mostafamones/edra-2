import { useEffect, useMemo, useRef, type ComponentType, type Ref } from "react";
import { StyleSheet } from "react-native";
import { WebView, type WebViewMessageEvent, type WebViewProps } from "react-native-webview";
import type { ShouldStartLoadRequest } from "react-native-webview/lib/WebViewTypes";

import type { YouTubeMaterial } from "../../api/studentPlayback.ts";
import type { PlayerModel, PlayerSource, PlayerSurface } from "./playerModel.ts";
import { allowEmbedNavigation, embedCommandScript, embedOrigin, parseEmbedMessage, youtubeEmbedHtml, YT_STATE, type EmbedCommand } from "./youtubeEmbed.ts";

/** The forwarded native handle (the package types omit the ref of its forwardRef component). */
type WebViewHandle = { injectJavaScript: (script: string) => void };
const EmbedWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

type Props = {
  model: PlayerModel;
  source: PlayerSource & { material: YouTubeMaterial };
  /** The configured HTTPS student origin: the embed's base URL and `origin` player variable. */
  origin: string;
  onEnded: () => void;
};

/**
 * A YouTube item in the official IFrame player (privacy-enhanced host) inside a locked-down WebView:
 * no navigation away from the embed, no new windows, no file access, no shared cookies and no link previews.
 * YouTube's own controls (including its fullscreen) are used; the app reads time and state from the player
 * API to report played ranges when the server tracks the video.
 */
export function YouTubeSurface({ model, source, origin, onEnded }: Props) {
  const web = useRef<WebViewHandle>(null);
  const ready = useRef(false);
  const playing = useRef(false);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const base = embedOrigin(origin);
  // Rebuilt only for a new source key (a new playback with its own start position).
  const { youtubeId } = source.material;
  const { key, startAt } = source;
  const html = useMemo(() => (base ? youtubeEmbedHtml(youtubeId, startAt, base) : null), [key, youtubeId, startAt, base]);

  useEffect(() => {
    const send = (command: EmbedCommand) => {
      if (ready.current) web.current?.injectJavaScript(embedCommandScript(command));
    };
    const surface: PlayerSurface = {
      play: () => send({ type: "play" }),
      pause: () => send({ type: "pause" }),
      seekTo: (seconds) => send({ type: "seek", seconds }),
      setRate: (rate) => send({ type: "rate", rate }),
    };
    model.attach(surface);
    return () => model.detach(surface);
  }, [model]);

  useEffect(() => {
    ready.current = false;
    playing.current = false;
  }, [source.key]);

  if (!html || !base) return null;

  const onMessage = (event: WebViewMessageEvent) => {
    const message = parseEmbedMessage(event.nativeEvent.data);
    if (!message) return;
    switch (message.type) {
      case "ready":
        ready.current = true;
        web.current?.injectJavaScript(embedCommandScript({ type: "rate", rate: model.speed }));
        model.sourceReady(source.key);
        if (source.autoplay) web.current?.injectJavaScript(embedCommandScript({ type: "play" }));
        return;
      case "state":
        if (message.state === YT_STATE.playing || message.state === YT_STATE.paused || message.state === YT_STATE.ended) {
          const isPlaying = message.state === YT_STATE.playing;
          if (isPlaying !== playing.current) {
            playing.current = isPlaying;
            model.playingChanged(isPlaying);
          }
        }
        if (message.state === YT_STATE.ended) onEndedRef.current();
        return;
      case "time":
        if (message.duration > 0) model.durationKnown(message.duration);
        model.timeUpdate(message.position, message.state === YT_STATE.playing, message.rate);
        return;
      case "error":
        model.playbackError(source.key);
    }
  };

  const onShouldStart = (request: ShouldStartLoadRequest) => allowEmbedNavigation(request.url, request.isTopFrame ?? true, base);

  return (
    <EmbedWebView
      key={source.key}
      ref={web}
      style={[StyleSheet.absoluteFill, styles.web]}
      source={{ html, baseUrl: `${base}/` }}
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={onShouldStart}
      onMessage={onMessage}
      javaScriptEnabled
      domStorageEnabled
      incognito
      thirdPartyCookiesEnabled={false}
      sharedCookiesEnabled={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      allowsLinkPreview={false}
      setSupportMultipleWindows={false}
      javaScriptCanOpenWindowsAutomatically={false}
      allowsInlineMediaPlayback
      allowsFullscreenVideo
      allowsPictureInPictureMediaPlayback={false}
      allowsAirPlayForMediaPlayback={false}
      mediaPlaybackRequiresUserAction={false}
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      onContentProcessDidTerminate={() => model.playbackError(source.key)}
      onRenderProcessGone={() => model.playbackError(source.key)}
      webviewDebuggingEnabled={__DEV__}
    />
  );
}

const styles = StyleSheet.create({
  web: { backgroundColor: "#000000" },
});
