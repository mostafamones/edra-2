import { useEffect, useRef, useState, type PointerEvent } from "react";
import { PauseIcon, PlayIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import { formatDuration } from "../media";
import { audioLevels, ConcernWaveform } from "./waveform";

const SPEEDS = [1, 1.5, 2] as const;
/** Flat bars shown until (or if) the browser decodes the recording. */
const FLAT = new Array<number>(48).fill(0);

/** Decodes the recording in the browser to draw its waveform; nothing extra is stored on the server. */
function useLevels(src: string) {
  const [levels, setLevels] = useState<number[] | null>(null);
  useEffect(() => {
    if (typeof OfflineAudioContext === "undefined" || typeof fetch !== "function") return;
    let live = true;
    void (async () => {
      try {
        const response = await fetch(src);
        if (!response.ok) return;
        const audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await response.arrayBuffer());
        if (live) setLevels(audioLevels(audio.getChannelData(0), audio.sampleRate));
      } catch { /* Undecodable audio keeps the flat waveform; playback is unaffected. */ }
    })();
    return () => { live = false; };
  }, [src]);
  return levels;
}

/**
 * Voice-note card with a seekable waveform and 1×/1.5×/2× speed. Recorder WebM often reports an
 * infinite duration, so the verified (or recorded) length is the fallback for the seek range.
 */
export function ConcernVoicePlayer({ src, durationSeconds, downloadUrl }: { src: string; durationSeconds: number | null; downloadUrl?: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const levels = useLevels(src);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [length, setLength] = useState(durationSeconds ?? 0);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [failed, setFailed] = useState(false);
  const toggle = () => {
    const element = audio.current;
    if (!element) return;
    if (element.paused) element.play().catch(() => setFailed(true)); else element.pause();
  };
  const cycle = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (audio.current) audio.current.playbackRate = next;
  };
  const seek = (value: number) => {
    const next = Math.min(Math.max(value, 0), length);
    setPosition(next);
    if (audio.current) audio.current.currentTime = next;
  };
  const scrub = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width > 0) seek((event.clientX - box.left) / box.width * length);
  };
  if (failed) return <p role="alert" className="text-sm text-muted-foreground">This voice note cannot play here.{downloadUrl && <> <a href={downloadUrl} className="underline underline-offset-2">Download</a></>}</p>;
  return <div className="flex w-72 max-w-full items-center gap-2 rounded-lg border bg-card px-1.5 py-2.5 pe-2 text-card-foreground shadow-xs">
    <audio ref={audio} src={src} preload="metadata" className="hidden"
      onLoadedMetadata={(event) => { const value = event.currentTarget.duration; if (Number.isFinite(value) && value > 0) setLength(value); event.currentTarget.playbackRate = speed; }}
      onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setPosition(0); }}
      onError={() => setFailed(true)} />
    <Button type="button" variant="ghost" size="icon-sm" className="shrink-0" aria-label={playing ? "Pause voice note" : "Play voice note"} onClick={toggle}>
      <HugeiconsIcon icon={playing ? PauseIcon : PlayIcon} strokeWidth={1.5} aria-hidden="true" />
    </Button>
    <div role="slider" tabIndex={0} aria-label="Seek voice note" aria-valuemin={0} aria-valuemax={Math.round(length)} aria-valuenow={Math.round(position)} aria-valuetext={formatDuration(position)}
      className="flex min-w-0 flex-1 cursor-pointer touch-none select-none rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onPointerDown={(event) => { event.currentTarget.setPointerCapture?.(event.pointerId); scrub(event); }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture?.(event.pointerId)) scrub(event); }}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight" || event.key === "ArrowUp") seek(position + 5);
        else if (event.key === "ArrowLeft" || event.key === "ArrowDown") seek(position - 5);
        else if (event.key === "Home") seek(0);
        else if (event.key === "End") seek(length);
        else return;
        event.preventDefault();
      }}>
      <ConcernWaveform stream={null} paused fit levels={levels ?? FLAT} progress={length > 0 && (playing || position > 0) ? position / length : 1} />
    </div>
    <div className="flex w-10 shrink-0 flex-col items-center">
      <span className="text-xs tabular-nums text-muted-foreground">{formatDuration(playing || position > 0 ? position : length)}</span>
      <Button type="button" variant="ghost" size="xs" className="h-5 px-1.5 text-[11px] tabular-nums text-muted-foreground" aria-label={`Playback speed ${speed}×`} onClick={cycle}>{speed}×</Button>
    </div>
  </div>;
}
