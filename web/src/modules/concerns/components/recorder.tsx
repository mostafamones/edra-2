import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp02Icon, Delete02Icon, PauseIcon, PlayIcon, StopIcon } from "@hugeicons/core-free-icons";
import { CONCERN_LIMITS } from "../contracts";
import { formatDuration } from "../media";
import { ConcernIconButton } from "./icon-button";
import { ConcernWaveform } from "./waveform";

/**
 * Recorder formats the server can measure, in preference order: Opus in WebM (Chromium, Edge,
 * Firefox, Safari 18.4+) or Ogg (Firefox). Browsers that can only record MP4/AAC (older Safari)
 * are told voice notes are unsupported rather than producing a file the server would refuse.
 */
const FORMATS = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus"];
const EXTENSIONS: Record<string, string> = { "audio/webm": "webm", "audio/ogg": "ogg" };
/** Stop early enough that container timing overhead keeps the take within the server's exact limit. */
const STOP_AT_SECONDS = CONCERN_LIMITS.voiceSeconds - 2;

export function concernVoiceFormat(): string | null {
  if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) return null;
  return FORMATS.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
}

function microphoneProblem(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "Microphone access is blocked. Allow it for this site, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found.";
  if (name === "NotReadableError" || name === "AbortError") return "The microphone is unavailable. Close other apps using it and try again.";
  return "Could not start recording.";
}

type Active = { recorder: MediaRecorder | null; stream: MediaStream | null; timer: number | null; url: string | null };
/** Stops the recorder and microphone and frees the review URL. */
function releaseRecording(active: { current: Active }) {
  const current = active.current;
  if (current.timer !== null) window.clearInterval(current.timer);
  if (current.recorder && current.recorder.state !== "inactive") current.recorder.stop();
  current.stream?.getTracks().forEach((track) => track.stop());
  if (current.url) URL.revokeObjectURL(current.url);
  active.current = { recorder: null, stream: null, timer: null, url: null };
}

type Review = { blob: Blob; url: string; seconds: number; type: string };
type State = { status: "idle" | "requesting" | "recording" | "paused" | "stopping" } | { status: "review"; review: Review } | { status: "error"; message: string };

/**
 * Records a voice message inline, with pause, stop, review, and direct sending.
 * Closing, collapsing the panel or leaving the concern stops the microphone and discards the take.
 */
export function ConcernRecorder({ onSend, onClose, onError }: { onSend: (voice: { blob: Blob; name: string; durationSeconds: number }) => boolean; onClose: () => void; onError: (message: string) => void }) {
  const [state, setState] = useState<State>({ status: "idle" });
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const session = useRef(0);
  const sendRequested = useRef(false);
  const delivered = useRef(false);
  const callbacks = useRef({ onSend, onClose });
  useLayoutEffect(() => { callbacks.current = { onSend, onClose }; }, [onSend, onClose]);
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const active = useRef<Active>({ recorder: null, stream: null, timer: null, url: null });

  const release = () => releaseRecording(active);

  const reportError = useEffectEvent((message: string) => onError(message));
  useEffect(() => {
    if (state.status === "error") reportError(state.message);
  }, [state]);

  const autoStart = useEffectEvent(() => { void start(); });

  useEffect(() => {
    autoStart();
    // Recover from a denied prompt once the person allows the microphone in browser settings.
    let status: PermissionStatus | null = null;
    const changed = () => { if (status?.state !== "denied") setState((current) => current.status === "error" ? { status: "idle" } : current); };
    navigator.permissions?.query({ name: "microphone" as PermissionName }).then((result) => { status = result; result.addEventListener("change", changed); }, () => {});
    return () => {
      status?.removeEventListener("change", changed);
      session.current += 1;
      releaseRecording(active);
      setState({ status: "idle" });
    };
  }, []);

  async function start() {
    if (window.isSecureContext === false) {
      setState({ status: "error", message: "Microphone access requires HTTPS. Open this app over HTTPS to record a voice note." });
      return;
    }
    const type = concernVoiceFormat();
    if (!type) { setState({ status: "error", message: "Voice notes are not supported in this browser." }); return; }
    const token = ++session.current;
    release();
    sendRequested.current = false; delivered.current = false;
    setState({ status: "requesting" }); setElapsed(0);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      if (token === session.current) setState({ status: "error", message: microphoneProblem(error) });
      return;
    }
    // Closed or restarted while the permission prompt was open: release the late stream at once.
    if (token !== session.current) { stream.getTracks().forEach((track) => track.stop()); return; }
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: type });
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      setState({ status: "error", message: "Voice notes are not supported in this browser." });
      return;
    }
    const chunks: Blob[] = [];
    let began = performance.now();
    let recordedMs = 0;
    let paused = false;
    const duration = () => (recordedMs + (paused ? 0 : performance.now() - began)) / 1000;
    recorder.onpause = () => { recordedMs += performance.now() - began; paused = true; };
    recorder.onresume = () => { paused = false; began = performance.now(); };
    recorder.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data); };
    recorder.onerror = () => {
      if (token !== session.current) return;
      session.current += 1; release();
      setState({ status: "error", message: "Recording failed. Try again." });
    };
    recorder.onstop = () => {
      if (token !== session.current) return;
      const seconds = Math.min(duration(), STOP_AT_SECONDS);
      const recorded = (recorder.mimeType || type).split(";")[0];
      const blob = new Blob(chunks, { type: recorded });
      const current = active.current;
      if (current.timer !== null) window.clearInterval(current.timer);
      current.stream?.getTracks().forEach((track) => track.stop());
      if (blob.size === 0) { active.current = { recorder: null, stream: null, timer: null, url: null }; setState({ status: "error", message: "Nothing was recorded. Try again." }); return; }
      setStream(null);
      const url = URL.createObjectURL(blob);
      active.current = { recorder: null, stream: null, timer: null, url };
      const review = { blob, url, seconds, type: recorded };
      setState({ status: "review", review });
      if (sendRequested.current) { sendRequested.current = false; deliver(review); }
    };
    const timer = window.setInterval(() => {
      const seconds = duration();
      setElapsed(seconds);
      // The server measures the stored recording itself; this stop keeps takes within its limit.
      if (seconds >= STOP_AT_SECONDS && recorder.state === "recording") recorder.stop();
    }, 250);
    active.current = { recorder, stream, timer, url: null };
    setStream(stream);
    recorder.start(1000);
    setState({ status: "recording" });
  }

  const stop = () => {
    if (active.current.recorder && active.current.recorder.state !== "inactive") {
      setState({ status: "stopping" });
      active.current.recorder.stop();
    }
  };
  const discard = () => { session.current += 1; release(); setState({ status: "idle" }); };
  const close = () => { discard(); callbacks.current.onClose(); };

  if (state.status === "error") return null;

  function deliver(review: Review) {
    if (delivered.current) return;
    delivered.current = true;
    const { blob, seconds, type } = review;
    if (callbacks.current.onSend({ blob, name: `Voice note ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }).replace(/[^\w ]/g, "-")}.${EXTENSIONS[type] ?? "webm"}`, durationSeconds: seconds })) close();
    else delivered.current = false;
  }
  const reviewing = state.status === "review";
  const canSend = reviewing || state.status === "recording" || state.status === "paused";
  const muted = "text-muted-foreground";
  return <div className="flex min-h-11 w-full min-w-0 flex-wrap items-center p-1.5" role="group" aria-label="Voice message">
    <ConcernIconButton label="Discard voice note" icon={Delete02Icon} className="text-destructive hover:text-destructive" onClick={close} />
    <div className="flex min-w-12 flex-1 items-center gap-2 px-2" role="status" aria-label={state.status === "paused" ? "Recording paused" : state.status === "recording" ? "Recording" : reviewing ? "Voice note ready" : "Preparing voice note"}>
      {!reviewing && <span className={`size-1.5 shrink-0 rounded-full bg-destructive ${state.status === "recording" ? "animate-pulse motion-reduce:animate-none" : ""}`} aria-hidden="true" />}
      <span role="timer" aria-label="Recording time" className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatDuration(reviewing ? position || state.review.seconds : elapsed)}</span>
      <ConcernWaveform stream={stream} paused={state.status !== "recording"} fit={reviewing} progress={reviewing && state.review.seconds > 0 ? position / state.review.seconds : 1} />
    </div>
    {reviewing && <>
      <audio ref={audio} src={state.review.url} preload="metadata" className="hidden"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onTimeUpdate={event => setPosition(event.currentTarget.currentTime)}
        onEnded={() => { setPlaying(false); setPosition(0); }}
        onError={() => { setPlaying(false); setPlaybackFailed(true); }} />
      <ConcernIconButton label={playing ? "Pause voice note" : "Play voice note"} icon={playing ? PauseIcon : PlayIcon} className={muted} onClick={() => {
        setPlaybackFailed(false);
        if (playing) audio.current?.pause();
        else void audio.current?.play().catch(() => setPlaybackFailed(true));
      }} />
    </>}
    {(state.status === "recording" || state.status === "paused") && <>
      <ConcernIconButton label={state.status === "paused" ? "Resume recording" : "Pause recording"} icon={state.status === "paused" ? PlayIcon : PauseIcon} className={muted} onClick={() => {
        const recorder = active.current.recorder;
        if (recorder?.state === "recording") { recorder.pause(); setState({ status: "paused" }); }
        else if (recorder?.state === "paused") { recorder.resume(); setState({ status: "recording" }); }
      }} />
      <ConcernIconButton label="Stop recording" icon={StopIcon} className={muted} onClick={stop} />
    </>}
    {state.status === "requesting" && <span className="sr-only">Waiting for microphone…</span>}
    <ConcernIconButton label="Send voice note" icon={ArrowUp02Icon} variant={canSend ? "default" : "ghost"} className={`ml-1.5 ${canSend ? "rounded-md" : muted}`} disabled={!canSend} onClick={() => {
      if (state.status === "review") deliver(state.review);
      else if (canSend && !sendRequested.current) { sendRequested.current = true; stop(); }
    }} />
    {playbackFailed && <span role="alert" className="w-full px-2 text-xs text-destructive">Could not play this voice note. Try again.</span>}
  </div>;
}
