import type {
  Checkpoint,
  CheckpointReceipt,
  LessonRef,
  Material,
  PlaybackResult,
  PlaybackService,
  ProgressSession,
  WatchedRange,
} from "../api/studentPlayback.ts";
import { Model } from "../core/model.ts";
import { PREVIEW_PLAYER, type PreviewPlayerScenario } from "./samples.ts";

/** Synthetic ids for the preview lesson and its three videos. */
export const PREVIEW_PLAYER_IDS = {
  academy: "7a000000-0000-4000-8000-000000000001",
  lesson: "7a000000-0000-4000-8000-000000000002",
  items: ["7a000000-0000-4000-8000-000000000011", "7a000000-0000-4000-8000-000000000012", "7a000000-0000-4000-8000-000000000013"],
} as const;

const STREAM_DURATION = 635;
const YOUTUBE_DURATION = 634;

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

/**
 * A deterministic playback service for the development preview. Credentials are public sample media,
 * never signed Edra URLs; checkpoints are applied with the server's sequence rule and unique coverage so the
 * log shows what would count. Nothing reaches an Edra service.
 */
export class PreviewPlaybackService extends Model implements PlaybackService {
  readonly log: string[] = [];
  private readonly scenario: PreviewPlayerScenario;
  private readonly documentKind: "document" | "image";
  private authorizations = 0;
  private sessions = 0;
  private saves = 0;
  private readonly accepted = new Map<string, number>();
  private readonly coverage = new Map<string, WatchedRange[]>();
  private readonly sessionItems = new Map<string, string>();

  constructor(scenario: PreviewPlayerScenario, documentKind: "document" | "image" = "document") {
    super();
    this.scenario = scenario;
    this.documentKind = documentKind;
  }

  async authorize(lesson: LessonRef, itemId: string): Promise<PlaybackResult<Material>> {
    await wait(400, lesson.signal);
    this.authorizations += 1;
    const result: PlaybackResult<Material> = itemId === "00000000-0000-4000-8000-000000000173"
      ? { ok: true, value: { itemId, kind: "document", url: PREVIEW_PLAYER.media[this.documentKind], expiresAt: new Date(Date.now() + 120_000).toISOString() } }
      : this.authorization(itemId);
    this.note(`authorize #${this.authorizations} → ${result.ok ? describe(result.value) : result.failure.kind}`);
    return result;
  }

  async openProgressSession(lesson: LessonRef, itemId: string): Promise<PlaybackResult<ProgressSession>> {
    await wait(300, lesson.signal);
    this.sessions += 1;
    const sessionId = `7a000000-0000-4000-8000-${String(100 + this.sessions).padStart(12, "0")}`;
    this.sessionItems.set(sessionId, itemId);
    const result = this.session(itemId, sessionId);
    this.note(
      `session #${this.sessions} → ${result.ok ? (result.value.tracked ? `tracked ${result.value.durationSeconds}s from ${result.value.positionSeconds}s` : "untracked") : result.failure.kind}`,
    );
    return result;
  }

  async saveCheckpoint(lesson: LessonRef, sessionId: string, checkpoint: Checkpoint): Promise<PlaybackResult<CheckpointReceipt>> {
    await wait(250, lesson.signal);
    this.saves += 1;
    const ranges = checkpoint.ranges.map(([from, to]) => `${from.toFixed(1)}–${to.toFixed(1)}`).join(", ") || "no ranges";
    if (this.scenario === "playerFlaky" && this.saves % 2 === 1) {
      // The server applies it, but the response is lost: the client must resend the same body.
      this.apply(sessionId, checkpoint);
      this.note(`checkpoint #${checkpoint.sequence} [${ranges}] → response lost`);
      return { ok: false, failure: { kind: "network" } };
    }
    if (this.scenario === "playerSessionLost" && this.saves === 1) {
      this.note(`checkpoint #${checkpoint.sequence} [${ranges}] → session unknown`);
      return { ok: false, failure: { kind: "progress", reason: "session" } };
    }
    const repeated = (this.accepted.get(sessionId) ?? 0) >= checkpoint.sequence;
    const receipt = this.apply(sessionId, checkpoint);
    this.note(`checkpoint #${checkpoint.sequence} [${ranges}] → ${repeated ? "already applied, " : ""}${Math.round(receipt.watchedSeconds)}s unique${receipt.completed ? ", completed" : ""}`);
    return { ok: true, value: receipt };
  }

  private authorization(itemId: string): PlaybackResult<Material> {
    const expiresAt = new Date(Date.now() + (this.scenario === "playerRenewal" || this.scenario === "playerAccessEnds" ? 75_000 : 15 * 60_000)).toISOString();
    switch (this.scenario) {
      case "playerOrder":
        return { ok: false, failure: { kind: "order_required" } };
      case "playerSuspended":
        return { ok: false, failure: { kind: "learning_unavailable", reason: "suspended" } };
      case "playerPlaceholder":
        return { ok: true, value: { itemId, kind: "video", source: "placeholder", expiresAt } };
      case "playerProvider":
        if (this.authorizations === 1) return { ok: false, failure: { kind: "provider" } };
        break;
      case "playerAccessEnds":
        if (this.authorizations > 1) return { ok: false, failure: { kind: "access_required" } };
        break;
      case "playerYouTube":
      case "playerYouTubeUntracked":
        return { ok: true, value: { itemId, kind: "video", source: "youtube", youtubeId: PREVIEW_PLAYER.media.youtube, expiresAt } };
    }
    return {
      ok: true,
      value: {
        itemId,
        kind: "video",
        source: "stream",
        streamUrl: PREVIEW_PLAYER.media.stream,
        thumbnailUrl: PREVIEW_PLAYER.media.poster,
        storyboardUrl: PREVIEW_PLAYER.media.poster,
        expiresAt,
      },
    };
  }

  private session(itemId: string, sessionId: string): PlaybackResult<ProgressSession> {
    if (this.scenario === "playerOrder") return { ok: false, failure: { kind: "order_required" } };
    if (this.scenario === "playerSuspended") return { ok: false, failure: { kind: "learning_unavailable", reason: "suspended" } };
    if (this.scenario === "playerPlaceholder") return { ok: false, failure: { kind: "material_unavailable" } };
    if (this.scenario === "playerYouTubeUntracked") return { ok: true, value: { sessionId, itemId, tracked: false, durationSeconds: null, positionSeconds: 0 } };
    const duration = this.scenario === "playerYouTube" ? YOUTUBE_DURATION : STREAM_DURATION;
    const position = this.scenario === "playerStream" ? 90 : this.scenario === "playerAutoAdvance" && itemId === PREVIEW_PLAYER_IDS.items[0] ? duration - 20 : 0;
    return { ok: true, value: { sessionId, itemId, tracked: true, durationSeconds: duration, positionSeconds: position } };
  }

  /** The server's rule: apply only a sequence above the last accepted one; union ranges into coverage. */
  private apply(sessionId: string, checkpoint: Checkpoint): CheckpointReceipt {
    const duration = this.scenario === "playerYouTube" ? YOUTUBE_DURATION : STREAM_DURATION;
    const item = this.sessionItems.get(sessionId) ?? sessionId;
    const covered = this.coverage.get(item) ?? [];
    if (checkpoint.sequence > (this.accepted.get(sessionId) ?? 0)) {
      this.accepted.set(sessionId, checkpoint.sequence);
      this.coverage.set(item, union([...covered, ...checkpoint.ranges]));
    }
    const watched = (this.coverage.get(item) ?? []).reduce((sum, [from, to]) => sum + (to - from), 0);
    return { positionSeconds: checkpoint.positionSeconds, watchedSeconds: watched, durationSeconds: duration, completed: watched >= duration * 0.9 };
  }

  private note(entry: string): void {
    this.log.unshift(`${new Date().toLocaleTimeString()} ${entry}`);
    this.log.length = Math.min(this.log.length, 40);
    this.changed();
  }
}

function describe(material: Material): string {
  const expires = new Date(material.expiresAt).toLocaleTimeString();
  return material.kind === "document" ? `document until ${expires}` : `${material.source} until ${expires}`;
}

function union(ranges: readonly WatchedRange[]): WatchedRange[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [from, to] of sorted) {
    const last = merged.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}
