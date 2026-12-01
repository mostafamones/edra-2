import { useEffect, useRef } from "react";

/** Compress the whole recording into available bars, retaining the loudest peak in each interval. */
export function voiceEnvelope(peaks: number[], bars: number) {
  const count = Math.min(peaks.length, Math.max(1, bars));
  return Array.from({ length: count }, (_, index) => {
    const from = Math.floor(index * peaks.length / count);
    const to = Math.floor((index + 1) * peaks.length / count);
    let peak = 0;
    for (let at = from; at < to; at++) peak = Math.max(peak, peaks[at]);
    return peak;
  });
}

/** Prints successive microphone intervals from left to right; pauses and review retain the take. */
export function ConcernWaveform({ stream, paused, progress = 1 }: { stream: MediaStream | null; paused: boolean; progress?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const peaks = useRef<number[]>([]);
  useEffect(() => {
    const element = canvas.current;
    if (!element || typeof CanvasRenderingContext2D === "undefined") return;
    const pen = element.getContext("2d");
    if (!pen) return;
    let context: AudioContext | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let analyser: AnalyserNode | undefined;
    if (stream && !paused && typeof AudioContext !== "undefined") {
      try {
        context = new AudioContext();
        analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        source = context.createMediaStreamSource(stream);
        source.connect(analyser);
        void context.resume().catch(() => {});
      } catch { /* Recording still works if the browser cannot analyze microphone audio. */ }
    }
    const samples = new Uint8Array(2048);
    let sampledAt = 0;
    let frame = 0;
    const paint = () => {
      const width = Math.max(1, element.clientWidth);
      const height = 28;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      if (element.width !== Math.round(width * scale) || element.height !== height * scale) {
        element.width = Math.round(width * scale); element.height = height * scale;
      }
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, width, height);
      pen.fillStyle = getComputedStyle(element).color;
      const bars = voiceEnvelope(peaks.current, Math.floor(width / 4));
      bars.forEach((peak, index) => {
        const barHeight = Math.max(2, Math.min(1, Math.sqrt(peak) * 1.8) * (height - 4));
        pen.globalAlpha = (index + 0.5) / bars.length <= progress ? 1 : 0.3;
        pen.fillRect(index * 4, (height - barHeight) / 2, 2, barHeight);
      });
      pen.globalAlpha = 1;
    };
    const tick = (now: number) => {
      if (analyser && now - sampledAt >= 80) {
        analyser.getByteTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) energy += ((sample - 128) / 128) ** 2;
        peaks.current.push(Math.sqrt(energy / samples.length));
        sampledAt = now;
        paint();
      }
      if (analyser) frame = requestAnimationFrame(tick);
    };
    paint();
    if (analyser) frame = requestAnimationFrame(tick);
    const observer = new ResizeObserver(paint);
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      source?.disconnect();
      if (context) void context.close().catch(() => {});
    };
  }, [stream, paused, progress]);
  return <canvas ref={canvas} className="h-7 min-w-0 flex-1 text-primary" aria-hidden="true" />;
}
