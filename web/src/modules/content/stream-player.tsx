import { useEffect, useRef, useState, type ComponentPropsWithoutRef, type Ref } from "react";
import type Hls from "hls.js";

type Props = Omit<ComponentPropsWithoutRef<"video">, "src" | "poster"> & {
  /** Signed HLS playlist URL. A renewed URL for the same video swaps its token without reloading. */
  src: string;
  poster?: string;
  title: string;
  startTime?: number;
  watermark?: string;
  ref?: Ref<HTMLVideoElement>;
};

const WATERMARK_POSITIONS = [
  { top: "14%", left: "12%" },
  { top: "18%", left: "72%" },
  { top: "46%", left: "38%" },
  { top: "70%", left: "18%" },
  { top: "74%", left: "68%" },
] as const;

/** The signed path prefix or query carried by Bunny playlist URLs and required on relative HLS segment requests. */
const tokenOf = (url: string) => {
  try {
    const parsed = new URL(url);
    const segment = parsed.pathname.split("/")[1];
    if (segment?.startsWith("bcdn_token=")) return { host: parsed.origin, prefix: segment };
    const token = parsed.searchParams.get("token");
    const path = parsed.searchParams.get("token_path");
    const expires = parsed.searchParams.get("expires");
    return token && path && expires ? { host: parsed.origin, token, path, expires } : null;
  } catch { return null; }
};

/**
 * Signed HLS playback in a native `<video>` element. Uses hls.js where Media Source Extensions exist and the
 * browser's own HLS otherwise. Every media event reaches the caller unchanged so progress tracking keeps the
 * element's own semantics; `startTime` is applied once metadata is known.
 */
export function StreamPlayer({ src, poster, title, startTime, watermark, ref, className, style, ...video }: Props) {
  const [watermarkState, setWatermarkState] = useState({ visible: false, position: 0 });
  const element = useRef<HTMLVideoElement | null>(null);
  const latest = useRef(src);
  const initial = useRef({ src, startTime });
  useEffect(() => { latest.current = src; }, [src]);
  useEffect(() => {
    const media = element.current;
    if (!media) return;
    const { src: first, startTime: start } = initial.current;
    let hls: Hls | null = null, stopped = false, recoveries = 0;
    const seek = () => { if (start && start > 0) media.currentTime = start; };
    media.addEventListener("loadedmetadata", seek, { once: true });
    if (import.meta.env.SSR) return;
    void import("hls.js").then(({ default: Player }) => {
      if (stopped) return;
      if (!Player.isSupported()) { media.src = first; return; }
      hls = new Player({
        // Segment URLs inherit the playlist's path token; renewals replace it so long sittings keep playing.
        xhrSetup: (xhr, url) => {
          const current = tokenOf(latest.current);
          if (!current) return;
          try {
            const target = new URL(url, first);
            if (target.origin !== current.host) return;
            if ("prefix" in current && current.prefix) {
              const parts = target.pathname.split("/");
              if (parts[1]?.startsWith("bcdn_token=")) {
                parts[1] = current.prefix;
                target.pathname = parts.join("/");
              }
            } else if ("token" in current && current.token) {
              target.searchParams.set("token", current.token);
              target.searchParams.set("token_path", current.path);
              target.searchParams.set("expires", current.expires);
            }
            xhr.open("GET", target.toString(), true);
          } catch { /* Leave an invalid provider URL unchanged for hls.js to report. */ }
        },
      });
      hls.on(Player.Events.FRAG_LOADED, () => { recoveries = 0; });
      hls.on(Player.Events.ERROR, (_event, data) => {
        // A few recoveries cover a dropped connection or a just-renewed token; beyond that the error stands.
        if (!data.fatal || !hls || ++recoveries > 3) return;
        if (data.type === Player.ErrorTypes.NETWORK_ERROR) hls.startLoad();
        else if (data.type === Player.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
      });
      hls.loadSource(first);
      hls.attachMedia(media);
    });
    return () => {
      stopped = true;
      media.removeEventListener("loadedmetadata", seek);
      hls?.destroy();
    };
  }, []);
  useEffect(() => {
    const media = element.current;
    if (!watermark || !media) return;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    let showTimer: ReturnType<typeof setTimeout> | undefined;
    let position = 0;
    const clearTimers = () => {
      if (hideTimer) clearTimeout(hideTimer);
      if (showTimer) clearTimeout(showTimer);
      hideTimer = undefined;
      showTimer = undefined;
      setWatermarkState(current => ({ ...current, visible: false }));
    };
    const show = () => {
      position = (position + 1) % WATERMARK_POSITIONS.length;
      setWatermarkState({ visible: true, position });
      hideTimer = setTimeout(() => {
        setWatermarkState(current => ({ ...current, visible: false }));
        showTimer = setTimeout(show, 23000);
      }, 7000);
    };
    const schedule = () => {
      clearTimers();
      showTimer = setTimeout(show, 4000);
    };
    media.addEventListener("playing", schedule);
    media.addEventListener("pause", clearTimers);
    media.addEventListener("ended", clearTimers);
    return () => {
      clearTimers();
      media.removeEventListener("playing", schedule);
      media.removeEventListener("pause", clearTimers);
      media.removeEventListener("ended", clearTimers);
    };
  }, [watermark, src]);
  const position = WATERMARK_POSITIONS[watermarkState.position];
  return <div className={`relative ${className ?? ""}`} style={style}>
    <video
      ref={node => { element.current = node; if (typeof ref === "function") ref(node); else if (ref) ref.current = node; }}
      controls playsInline preload="metadata" poster={poster} aria-label={title} className="block h-full w-full" {...video} />
    {watermark && watermarkState.visible && <span aria-hidden="true" className="pointer-events-none absolute z-10 rounded bg-black/45 px-2 py-1 text-[10px] font-medium tracking-wide text-white/75 select-none" style={position}>{watermark}</span>}
  </div>;
}
