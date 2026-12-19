import type { JoinGroup, JoinProgram, JoinState } from "../../api/invitations.ts";
import { Model } from "../../core/model.ts";

export type EnrollOffer = Extract<JoinState, { result: "enroll" }>;
export type EnrollmentChoice = Readonly<{ trackId: string | null; groupId: string | null }>;

/** A picked group, or the permitted no-group option. */
export type GroupPick = Readonly<{ kind: "group"; id: string }> | Readonly<{ kind: "none" }>;

export type EnrollmentStep = "track" | "group";

export const ENROLLMENT_MESSAGES = {
  groupFilled: (name: string) => `${name} is full. Choose another group.`,
  groupGone: "Your group is no longer offered. Choose another group.",
  trackGone: "Your track is no longer offered. Choose another track.",
} as const;

/** A full group, or one with no seats left, can't be chosen. `seatsLeft: null` means no capacity limit. */
export function isAvailable(group: JoinGroup): boolean {
  return !group.full && group.seatsLeft !== 0;
}

/** The tracks to ask about: the offer's programs (all of the account's level), one per track. */
export function programsOf(offer: EnrollOffer): readonly JoinProgram[] {
  const seen = new Set<string | null>();
  return offer.programs.filter((program) => (seen.has(program.trackId) ? false : (seen.add(program.trackId), true)));
}

/** Ask for a track only when the level has several. */
export function needsTrack(offer: EnrollOffer): boolean {
  return programsOf(offer).length > 1;
}

/** `Sun & Tue · 4:30 PM` from the group's weekly slots (academy local time, as sent). */
export function scheduleLabel(group: JoinGroup, hour12 = true): string | null {
  if (group.slots.length === 0) return null;
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const time = (value: string) => {
    const [h, m] = value.split(":").map(Number) as [number, number];
    if (!hour12) return value;
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  };
  // Group days that share a start time, in week order: "Sun & Tue · 4:30 PM · Mon · 6:00 PM".
  const byTime = new Map<string, number[]>();
  for (const slot of [...group.slots].sort((a, b) => a.weekday - b.weekday)) {
    byTime.set(slot.startsAt, [...(byTime.get(slot.startsAt) ?? []), slot.weekday]);
  }
  return [...byTime.entries()].map(([startsAt, weekdays]) => `${weekdays.map((day) => days[day]).join(" & ")} · ${time(startsAt)}`).join(" · ");
}

/** "3 seats left" for limited groups, "Full" for full ones, nothing for unlimited. */
export function capacityLabel(group: JoinGroup): string | null {
  if (!isAvailable(group)) return "Full";
  if (group.seatsLeft === null) return null;
  return group.seatsLeft === 1 ? "1 seat left" : `${group.seatsLeft} seats left`;
}

/**
 * The student's track and group choice for one enrollment offer. Owned by the `JoinFlow`, so it survives a
 * refresh: after a full group, a changed choice or `ENTRY_CHANGED`, `sync` keeps the account level (fixed by
 * the server), keeps a track that is still offered and a group that still has room, and says which earlier
 * choice no longer holds. Nothing is chosen implicitly except the only track, or no group when the level has
 * no groups and joining without one is permitted.
 */
export class EnrollmentDraft extends Model {
  offer: EnrollOffer | null = null;
  step: EnrollmentStep = "group";
  /** `undefined` until a track is chosen; `null` is the level's no-track program. */
  trackId: string | null | undefined = undefined;
  group: GroupPick | null = null;
  notice: string | null = null;

  /** The program of the chosen track. */
  get program(): JoinProgram | null {
    if (!this.offer || this.trackId === undefined) return null;
    return programsOf(this.offer).find((program) => program.trackId === this.trackId) ?? null;
  }

  get canGoBack(): boolean {
    return this.step === "group" && this.offer !== null && needsTrack(this.offer);
  }

  /** The choice to confirm, or `null` while it is incomplete. */
  get choice(): EnrollmentChoice | null {
    const offer = this.offer;
    const program = this.program;
    if (!offer || !program || this.step !== "group" || !this.group) return null;
    if (this.group.kind === "none") return offer.groupOptional ? { trackId: program.trackId, groupId: null } : null;
    const id = this.group.id;
    const group = program.groups.find((item) => item.id === id);
    return group && isAvailable(group) ? { trackId: program.trackId, groupId: group.id } : null;
  }

  /** Applies a (re)resolved offer, keeping what still holds of the last sent `choice`, else of the draft. */
  sync(offer: EnrollOffer, sent: EnrollmentChoice | null): void {
    const previous = this.offer;
    const wanted: { trackId: string | null | undefined; group: GroupPick | null } = sent
      ? { trackId: sent.trackId, group: sent.groupId === null ? { kind: "none" } : { kind: "group", id: sent.groupId } }
      : { trackId: this.trackId, group: this.group };
    this.offer = offer;
    this.notice = null;
    const programs = programsOf(offer);

    if (programs.length === 1) {
      this.trackId = programs[0]!.trackId;
    } else if (wanted.trackId !== undefined && programs.some((program) => program.trackId === wanted.trackId)) {
      this.trackId = wanted.trackId;
    } else {
      if (wanted.trackId !== undefined && previous) this.notice = ENROLLMENT_MESSAGES.trackGone;
      this.trackId = undefined;
    }
    const reviewingTracks = previous && !sent && this.step === "track" && needsTrack(offer);
    this.step = this.trackId === undefined || reviewingTracks ? "track" : "group";
    this.group = this.reconcileGroup(wanted.group, previous);
    this.changed();
  }

  chooseTrack(trackId: string | null): void {
    const offer = this.offer;
    if (!offer || !programsOf(offer).some((program) => program.trackId === trackId)) return;
    const changedTrack = this.trackId !== trackId;
    this.trackId = trackId;
    this.step = "group";
    this.notice = null;
    this.group = changedTrack ? this.reconcileGroup(null, null) : this.group;
    this.changed();
  }

  chooseGroup(pick: GroupPick): void {
    const program = this.program;
    if (!program || !this.offer) return;
    if (pick.kind === "none" && !this.offer.groupOptional) return;
    if (pick.kind === "group") {
      const group = program.groups.find((item) => item.id === pick.id);
      if (!group || !isAvailable(group)) return;
    }
    this.group = pick;
    this.notice = null;
    this.changed();
  }

  back(): void {
    if (!this.canGoBack) return;
    this.step = "track";
    this.notice = null;
    this.changed();
  }

  private reconcileGroup(wanted: GroupPick | null, previous: EnrollOffer | null): GroupPick | null {
    const offer = this.offer;
    const program = this.program;
    if (!offer || !program) return null;
    // With no groups at this level, joining without one is the only (and implicit) choice when permitted.
    if (program.groups.length === 0) return offer.groupOptional ? { kind: "none" } : null;
    if (!wanted) return null;
    if (wanted.kind === "none") return offer.groupOptional ? wanted : null;
    const group = program.groups.find((item) => item.id === wanted.id);
    if (group && isAvailable(group)) return wanted;
    if (previous && this.notice === null) {
      const name = group?.name ?? previous.programs.flatMap((item) => item.groups).find((item) => item.id === wanted.id)?.name;
      this.notice = group && name ? ENROLLMENT_MESSAGES.groupFilled(name) : ENROLLMENT_MESSAGES.groupGone;
    }
    return null;
  }
}
