/**
 * The YouTube embed for `source: youtube` items: a local page that loads the official IFrame Player API in
 * privacy-enhanced mode (`youtube-nocookie.com`) inside a locked-down WebView. Only the validated 11-character
 * video id, a whole-second start and the validated HTTPS origin are written into the page. The page posts
 * typed, validated messages back; the app sends four commands. Navigation is restricted so the student can't
 * leave the embed for youtube.com or anywhere else inside the app.
 */

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/** Hosts the embedded player frame may load (never the top frame). */
const FRAME_HOSTS = new Set(["www.youtube-nocookie.com", "www.youtube.com", "youtube.com", "m.youtube.com", "s.ytimg.com", "i.ytimg.com"]);

/** Validates an HTTPS origin (scheme + host [+ port], no path) for the embed's base URL and `origin` var. */
export function embedOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** The page HTML, or `null` when an input is invalid (nothing unvalidated is ever interpolated). */
export function youtubeEmbedHtml(videoId: string, startSeconds: number, origin: string): string | null {
  const safeOrigin = embedOrigin(origin);
  if (!YOUTUBE_ID.test(videoId) || !safeOrigin) return null;
  const start = Number.isFinite(startSeconds) && startSeconds > 0 ? Math.floor(startSeconds) : 0;
  const config = JSON.stringify({ videoId, start, origin: safeOrigin });
  return `<!DOCTYPE html>
<html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://www.youtube.com https://s.ytimg.com; frame-src https://www.youtube-nocookie.com https://www.youtube.com; img-src https://i.ytimg.com; style-src 'unsafe-inline'">
<style>html,body{margin:0;padding:0;height:100%;background:#000;overflow:hidden}#player{position:absolute;top:0;left:0;width:100%;height:100%}</style>
</head><body><div id="player"></div>
<script>
(function () {
  var config = ${config};
  var player = null;
  var ready = false;
  function post(message) { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message)); }
  function sample() {
    if (!ready) return;
    var t = player.getCurrentTime(), s = player.getPlayerState(), r = player.getPlaybackRate(), d = player.getDuration();
    post({ type: "time", position: typeof t === "number" ? t : 0, state: typeof s === "number" ? s : -1, rate: typeof r === "number" ? r : 1, duration: typeof d === "number" ? d : 0 });
  }
  window.onYouTubeIframeAPIReady = function () {
    player = new YT.Player("player", {
      host: "https://www.youtube-nocookie.com",
      videoId: config.videoId,
      playerVars: { playsinline: 1, rel: 0, controls: 1, fs: 1, iv_load_policy: 3, start: config.start, origin: config.origin, enablejsapi: 1 },
      events: {
        onReady: function () { ready = true; post({ type: "ready" }); setInterval(sample, 500); },
        onStateChange: function (event) { post({ type: "state", state: event.data }); sample(); },
        onError: function (event) { post({ type: "error", code: typeof event.data === "number" ? event.data : 0 }); }
      }
    });
  };
  window.__edra = function (command) {
    if (!ready || !command || typeof command.type !== "string") return;
    if (command.type === "play") player.playVideo();
    else if (command.type === "pause") player.pauseVideo();
    else if (command.type === "seek" && typeof command.seconds === "number" && isFinite(command.seconds)) player.seekTo(Math.max(0, command.seconds), true);
    else if (command.type === "rate" && typeof command.rate === "number" && isFinite(command.rate)) player.setPlaybackRate(command.rate);
  };
  var script = document.createElement("script");
  script.src = "https://www.youtube.com/iframe_api";
  document.head.appendChild(script);
})();
</script>
</body></html>`;
}

export type EmbedCommand =
  | Readonly<{ type: "play" }>
  | Readonly<{ type: "pause" }>
  | Readonly<{ type: "seek"; seconds: number }>
  | Readonly<{ type: "rate"; rate: number }>;

/** JavaScript for `injectJavaScript`: a JSON literal handed to the page's command function. */
export function embedCommandScript(command: EmbedCommand): string {
  return `window.__edra && window.__edra(${JSON.stringify(command)}); true;`;
}

/** YouTube IFrame API player states. */
export const YT_STATE = { unstarted: -1, ended: 0, playing: 1, paused: 2, buffering: 3, cued: 5 } as const;

export type EmbedMessage =
  | Readonly<{ type: "ready" }>
  | Readonly<{ type: "state"; state: number }>
  | Readonly<{ type: "time"; position: number; state: number; rate: number; duration: number }>
  | Readonly<{ type: "error"; code: number }>;

function finite(value: unknown, min = Number.NEGATIVE_INFINITY): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= min ? value : null;
}

/** Parses a page message strictly; anything else (including frames posting arbitrary data) is ignored. */
export function parseEmbedMessage(data: string): EmbedMessage | null {
  if (data.length > 1_000) return null;
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const message = value as Record<string, unknown>;
  switch (message.type) {
    case "ready":
      return { type: "ready" };
    case "state": {
      const state = finite(message.state);
      return state === null ? null : { type: "state", state };
    }
    case "time": {
      const position = finite(message.position, 0);
      const state = finite(message.state);
      const rate = finite(message.rate, 0);
      const duration = finite(message.duration, 0);
      if (position === null || state === null || rate === null || duration === null) return null;
      return { type: "time", position, state, rate, duration };
    }
    case "error": {
      const code = finite(message.code);
      return code === null ? null : { type: "error", code };
    }
    default:
      return null;
  }
}

/**
 * Navigation policy: the top frame may only show the local page (`about:blank` or the base URL); the player
 * frame may load only YouTube's embed hosts over HTTPS. Everything else (the YouTube logo, "Watch on
 * YouTube", end-screen links, other schemes) is blocked rather than opened.
 */
export function allowEmbedNavigation(url: string, isTopFrame: boolean, base: string): boolean {
  if (url === "about:blank" || url.startsWith("about:srcdoc")) return true;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (isTopFrame) {
    const origin = embedOrigin(base);
    return origin !== null && parsed.origin === origin && (parsed.pathname === "/" || parsed.pathname === "");
  }
  return parsed.protocol === "https:" && FRAME_HOSTS.has(parsed.hostname);
}
