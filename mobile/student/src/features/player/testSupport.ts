import type {
  Checkpoint,
  CheckpointReceipt,
  LessonRef,
  Material,
  PlaybackFailure,
  PlaybackResult,
  PlaybackService,
  ProgressSession,
} from "../../api/studentPlayback.ts";
import type { Clock } from "../../core/clock.ts";

/** A manual clock: timers run only when the test advances time. */
export class ManualClock implements Clock {
  private time = Date.parse("2026-12-16T10:00:00.000Z");
  private timers: { id: number; at: number; run: () => void }[] = [];
  private nextId = 1;

  now(): number {
    return this.time;
  }

  setTimeout(run: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.timers.push({ id, at: this.time + ms, run });
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.timers = this.timers.filter((timer) => timer.id !== handle);
  }

  get pending(): number {
    return this.timers.length;
  }

  /** Advances time, running due timers in order (and awaiting microtasks between them). */
  async advance(ms: number): Promise<void> {
    const end = this.time + ms;
    for (;;) {
      await flush();
      const due = this.timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.timers = this.timers.filter((timer) => timer !== due);
      this.time = due.at;
      due.run();
    }
    this.time = end;
    await flush();
  }
}

export async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

export const ACADEMY = "8f1d2c3b-1111-4222-8333-444455556666";
export const LESSON = "1b7a4e1c-2222-4333-8444-555566667777";
export const ITEM = "2b7a4e1c-2222-4333-8444-555566667777";
export const SESSION = "3b7a4e1c-2222-4333-8444-555566667777";
export const SESSION_2 = "4b7a4e1c-2222-4333-8444-555566667777";

export function streamMaterial(expiresAt: string, url = "https://stream.example/a.m3u8?token=1"): Material {
  return { itemId: ITEM, kind: "video", source: "stream", streamUrl: url, thumbnailUrl: "https://image.example/t.jpg", storyboardUrl: "https://image.example/s.vtt", expiresAt };
}

export function trackedSession(id = SESSION, position = 0, duration = 600): ProgressSession {
  return { sessionId: id, itemId: ITEM, tracked: true, durationSeconds: duration, positionSeconds: position };
}

type Answer<T> = PlaybackResult<T> | Promise<PlaybackResult<T>>;

/** A scripted service: each queue answers in order; the last answer repeats. Records every call. */
export class ScriptedService implements PlaybackService {
  authorizations: Answer<Material>[] = [];
  sessions: Answer<ProgressSession>[] = [];
  checkpoints: (Answer<CheckpointReceipt> | ((checkpoint: Checkpoint) => Answer<CheckpointReceipt>))[] = [];
  readonly calls: { kind: "authorize" | "session" | "checkpoint"; lesson: LessonRef; sessionId?: string; checkpoint?: Checkpoint }[] = [];
  private counts = { authorize: 0, session: 0, checkpoint: 0 };

  authorize(lesson: LessonRef): Promise<PlaybackResult<Material>> {
    this.calls.push({ kind: "authorize", lesson });
    return Promise.resolve(pick(this.authorizations, this.counts.authorize++));
  }

  openProgressSession(lesson: LessonRef): Promise<PlaybackResult<ProgressSession>> {
    this.calls.push({ kind: "session", lesson });
    return Promise.resolve(pick(this.sessions, this.counts.session++));
  }

  saveCheckpoint(lesson: LessonRef, sessionId: string, checkpoint: Checkpoint): Promise<PlaybackResult<CheckpointReceipt>> {
    this.calls.push({ kind: "checkpoint", lesson, sessionId, checkpoint });
    const answer = pick(this.checkpoints, this.counts.checkpoint++);
    return Promise.resolve(typeof answer === "function" ? answer(checkpoint) : answer);
  }

  checkpointCalls(): Checkpoint[] {
    return this.calls.filter((call) => call.kind === "checkpoint").map((call) => call.checkpoint!);
  }

  count(kind: "authorize" | "session" | "checkpoint"): number {
    return this.calls.filter((call) => call.kind === kind).length;
  }
}

function pick<T>(answers: T[], index: number): T {
  if (!answers.length) throw new Error("no scripted answer");
  return answers[Math.min(index, answers.length - 1)];
}

export const ok = <T>(value: T): PlaybackResult<T> => ({ ok: true, value });
export const fail = (failure: PlaybackFailure): PlaybackResult<never> => ({ ok: false, failure });
export const receipt = (watched: number, completed = false, position = 0, duration = 600): PlaybackResult<CheckpointReceipt> =>
  ok({ positionSeconds: position, watchedSeconds: watched, durationSeconds: duration, completed });
