/**
 * Deliberate-departure detection for the native exam surface (docs/exams.md#departures). Pure, so the rules are
 * tested without a device; `production.ts` feeds it React Native `AppState` and the optional native hints.
 *
 * - Only a move to `background` opens an absence. `inactive` alone (permission and system prompts, Control
 *   Center, notification shade, call banners, Face ID, the app switcher peek) never counts.
 * - An absence is classified once, when the app is active again: repeated or coalesced lifecycle callbacks
 *   in one absence are one candidate, and nothing is decided while the operating system may suspend us.
 * - Exempt: app-initiated presentations (camera, photos, scanner, document picker, share sheet), with a short
 *   grace after they return because callbacks and lifecycle events arrive in either order; a screen lock or
 *   active call reported by the native hints; and anything that never returns (a crash or a kill leaves no
 *   candidate, so a restart adds no departure). Connection loss is not a lifecycle signal at all.
 * - Unclassified, never counted: the native evidence is missing, failed, late or malformed, did not observe the
 *   absence from its start, or cannot rule out a lock on this device (iOS without a passcode). An unclassified
 *   operating-system interruption is never proof of a deliberate departure.
 * - An absence counts only when it is armed (an editable attempt), none of the above applies and complete
 *   native evidence rules out a lock and a call.
 */

export type AppLifecycleState = "active" | "inactive" | "background" | "unknown" | "extension";

export type PresentationKind = "camera" | "photos" | "scanner" | "documents" | "share" | "system";

/**
 * What the native module observed during one absence.
 * - `tracked`: the module observed the absence from its start (otherwise a lock or call may have been missed).
 * - `lockDetectable`: this device can report a lock at all (iOS needs a passcode; Android reports screen-off).
 * - `locked` / `call`: a lock or an active call was seen during the absence.
 */
export type AbsenceHints = Readonly<{ tracked: boolean; lockDetectable: boolean; locked: boolean; call: boolean }>;

/** No usable evidence (no module, a failed, late or malformed probe): the absence is unclassified. */
export const NO_EVIDENCE: AbsenceHints = Object.freeze({ tracked: false, lockDetectable: false, locked: false, call: false });

/** Accepts only a well-formed probe result; anything else is no evidence. */
export function readHints(value: unknown): AbsenceHints {
  if (typeof value !== "object" || value === null) return NO_EVIDENCE;
  const v = value as Record<string, unknown>;
  if (typeof v.tracked !== "boolean" || typeof v.lockDetectable !== "boolean" || typeof v.locked !== "boolean" || typeof v.call !== "boolean") return NO_EVIDENCE;
  return { tracked: v.tracked, lockDetectable: v.lockDetectable, locked: v.locked, call: v.call };
}

export type DepartureCandidate = Readonly<{ startedAt: number; questionId: string | null }>;

export type Classification =
  | Readonly<{ kind: "departure"; candidate: DepartureCandidate }>
  | Readonly<{ kind: "exempt"; reason: "presentation" | "locked" | "call" | "disarmed" | "unclassified" }>;

/** After a presentation ends, lifecycle events that arrive within this window are still part of it. */
export const PRESENTATION_GRACE_MS = 2_000;

/** Another registry of app-initiated presentations (the exam uploads picker): active or in grace at `atMs`. */
export type PresentationSource = Readonly<{ covers(atMs: number): boolean }>;

export class AbsenceClassifier {
  private readonly now: () => number;
  private readonly sources: readonly PresentationSource[];
  private presentations = 0;
  private lastPresentationEnd = Number.NEGATIVE_INFINITY;
  private absence: { candidate: DepartureCandidate; exempt: boolean; armed: boolean } | null = null;

  constructor(now: () => number, sources: readonly PresentationSource[] = []) {
    this.now = now;
    this.sources = sources;
  }

  private covers(at: number) {
    return this.presentations > 0 || at - this.lastPresentationEnd < PRESENTATION_GRACE_MS || this.sources.some((source) => source.covers(at));
  }

  get presenting() {
    return this.covers(this.now());
  }

  get away() {
    return this.absence !== null;
  }

  /** Call before launching a picker/camera/scanner/share flow; call the returned function when it returns. */
  beginPresentation(): () => void {
    this.presentations += 1;
    if (this.absence) this.absence.exempt = true;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.presentations -= 1;
      this.lastPresentationEnd = this.now();
    };
  }

  /**
   * Feeds one lifecycle transition. Returns the active-state result only when an absence ends; callers
   * then resolve the hints and call `classify`. `armed`/`questionId` are read when the absence starts.
   */
  transition(state: AppLifecycleState, context: () => { armed: boolean; questionId: string | null }): "returned" | null {
    if (state === "background") {
      if (!this.absence) {
        const { armed, questionId } = context();
        this.absence = { candidate: { startedAt: this.now(), questionId }, exempt: this.presenting, armed };
      } else if (this.presenting) {
        this.absence.exempt = true;
      }
      return null;
    }
    if (state === "active" && this.absence) return "returned";
    return null;
  }

  /** Classifies and closes the open absence (after `transition` returned "returned"). */
  classify(hints: AbsenceHints): Classification | null {
    const absence = this.absence;
    if (!absence) return null;
    this.absence = null;
    if (!absence.armed) return { kind: "exempt", reason: "disarmed" };
    if (absence.exempt || this.presenting || this.covers(absence.candidate.startedAt)) return { kind: "exempt", reason: "presentation" };
    if (hints.locked) return { kind: "exempt", reason: "locked" };
    if (hints.call) return { kind: "exempt", reason: "call" };
    if (!hints.tracked || !hints.lockDetectable) return { kind: "exempt", reason: "unclassified" };
    return { kind: "departure", candidate: absence.candidate };
  }

  /** Forgets an open absence (the attempt ended or the screen closed). */
  reset() {
    this.absence = null;
  }
}

export type DepartureContext = { eventId: string; questionId: string | null; generation: number };

/**
 * One departure episode at a time: a new one opens only after the previous warning was acknowledged and the
 * student explicitly continued. No time-based debounce.
 */
export class DepartureEpisodes {
  episode: { event: DepartureContext; acknowledged: boolean } | null = null;
  finished = false;

  signal(create: () => DepartureContext) {
    if (this.finished) return null;
    if (this.episode) return null;
    this.episode = { event: create(), acknowledged: false };
    return this.episode.event;
  }

  restore(event: DepartureContext, acknowledged: boolean) {
    if (this.finished) return;
    this.episode = { event, acknowledged };
  }

  acknowledge(eventId: string) {
    if (this.episode?.event.eventId === eventId) this.episode.acknowledged = true;
  }

  continue() {
    if (this.finished || !this.episode?.acknowledged) return false;
    this.episode = null;
    return true;
  }

  finish() {
    this.finished = true;
    this.episode = null;
  }
}
