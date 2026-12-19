import { useEffect, useRef, type ComponentPropsWithoutRef, type Ref } from "react";
import type Hls from "hls.js";

type Props = Omit<ComponentPropsWithoutRef<"video">, "src" | "poster"> & {
  /** Signed HLS playlist URL. A renewed URL for the same video swaps its token without reloading. */
  src: string;
  poster?: string;
  title: string;
  startTime?: number;
  ref?: Ref<HTMLVideoElement>;
};

/** The leading `bcdn_token=…` path segment of a signed URL, which authorizes everything below it. */
const TOKEN = /^(https:\/\/[^/]+\/)bcdn_token=[^/]*/;
const tokenOf = (url: string) => TOKEN.exec(url)?.[0] ?? null;

/**
 * Signed HLS playback in a native `<video>` element. Uses hls.js where Media Source Extensions exist and the
 * browser's own HLS otherwise. Every media event reaches the caller unchanged so progress tracking keeps the
 * element's own semantics; `startTime` is applied once metadata is known.
 */
export function StreamPlayer({ src, poster, title, startTime, ref, ...video }: Props) {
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
    void import("hls.js").then(({ default: Player }) => {
      if (stopped) return;
      if (!Player.isSupported()) { media.src = first; return; }
      hls = new Player({
        // Segment URLs inherit the playlist's path token; renewals replace it so long sittings keep playing.
        xhrSetup: (xhr, url) => {
          const current = tokenOf(latest.current), used = tokenOf(url);
          if (current && used && current !== used && url.startsWith(TOKEN.exec(latest.current)![1])) xhr.open("GET", url.replace(used, current), true);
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
  return <video
    ref={node => { element.current = node; if (typeof ref === "function") ref(node); else if (ref) ref.current = node; }}
    controls playsInline preload="metadata" poster={poster} aria-label={title} {...video} />;
}
