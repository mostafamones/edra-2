import { useEffect, useRef } from "react";

/** Resample the whole take to exactly `bars` bars: averages when compressing, repeats samples when stretching. */
export function voiceEnvelope(peaks: number[], bars: number) {
  if (!peaks.length) return [];
  const count = Math.max(1, bars);
  return Array.from({ length: count }, (_, index) => {
    const from = Math.floor(index * peaks.length / count);
    const to = Math.max(from + 1, Math.floor((index + 1) * peaks.length / count));
    let sum = 0;
    for (let at = from; at < to; at++) sum += peaks[at];
    return sum / (to - from);
  });
}

/** Root-mean-square level of each 80 ms window, the same measure the recorder prints live. */
export function audioLevels(samples: Float32Array, rate: number) {
  const window = Math.max(1, Math.round(rate * 0.08));
  const levels: number[] = [];
  for (let from = 0; from < samples.length; from += window) {
    const to = Math.min(samples.length, from + window);
    let energy = 0;
    for (let at = from; at < to; at++) energy += samples[at] ** 2;
    levels.push(Math.sqrt(energy / (to - from)));
  }
  return levels;
}

/** Prints successive microphone intervals from left to right; pauses retain the take; `fit` resamples it to the full width. */
export function ConcernWaveform({ stream, paused, fit = false, progress = 1, levels }: { stream: MediaStream | null; paused: boolean; fit?: boolean; progress?: number; levels?: number[] }) {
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
      const slots = Math.floor(width / 4);
      // While recording, newest bars scroll in at the right instead of re-compressing the whole take every sample.
      const source = levels ?? peaks.current;
      const bars = fit ? voiceEnvelope(source, slots) : source.slice(-slots);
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
  }, [stream, paused, fit, progress, levels]);
  return <canvas ref={canvas} className="h-7 min-w-0 flex-1 text-foreground" aria-hidden="true" />;
}
