import assert from "node:assert/strict";
import { test } from "node:test";

import type { InvitationPreviewResult } from "../../api/invitationPreview.ts";
import type { Confirmation, JoinGroup, JoinIntent, JoinOutcome, JoinProgram, JoinService, JoinState } from "../../api/invitations.ts";
import { AccountScope } from "../../core/scope.ts";
import { flush } from "../registration/testSupport.ts";
import { ENROLLMENT_MESSAGES, EnrollmentDraft, capacityLabel, needsTrack, scheduleLabel, type EnrollOffer } from "./enrollment.ts";
import { JoinFlow } from "./joinFlow.ts";
import { JOIN_MESSAGES } from "./messages.ts";

const ACADEMY = { id: "6f1c2f0e-8a4b-4c1d-9e2f-0123456789ab", name: "Newton Academy", icon: "physics/orbit" };
const FIRST = "a".repeat(64) as Confirmation;
const SECOND = "b".repeat(64) as Confirmation;
const SCIENCE = "11111111-1111-4111-8111-1111111111a1";
const ARTS = "11111111-1111-4111-8111-1111111111a2";
const A = "22222222-2222-4222-8222-2222222222a1";
const B = "22222222-2222-4222-8222-2222222222b2";
const C = "22222222-2222-4222-8222-2222222222c3";

const group = (id: string, name: string, seatsLeft: number | null, full = false): JoinGroup => ({
  id,
  name,
  full,
  seatsLeft,
  slots: [
    { weekday: 0, startsAt: "16:30", location: "Hall 1" },
    { weekday: 2, startsAt: "16:30", location: "Hall 1" },
  ],
});
const program = (trackId: string | null, trackName: string | null, groups: JoinGroup[]): JoinProgram => ({
  levelId: "second-secondary",
  levelName: "Second Secondary",
  trackId,
  trackName,
  groups,
});
const offer = (programs: JoinProgram[], options: Partial<EnrollOffer> = {}): EnrollOffer => ({
  result: "enroll",
  academy: ACADEMY,
  confirmation: FIRST,
  returning: false,
  programs,
  groupOptional: true,
  ...options,
});

test("a single program skips the track step; groups and no group are chosen explicitly", () => {
  const draft = new EnrollmentDraft();
  draft.sync(offer([program(SCIENCE, "Science", [group(A, "Group A", 3), group(C, "Group C", 0, true)])]), null);
  assert.equal(draft.step, "group");
  assert.equal(draft.trackId, SCIENCE);
  assert.equal(draft.canGoBack, false);
  assert.equal(draft.choice, null, "nothing is chosen implicitly");
  draft.chooseGroup({ kind: "group", id: C });
  assert.equal(draft.choice, null, "a full group can't be chosen");
  draft.chooseGroup({ kind: "none" });
  assert.deepEqual(draft.choice, { trackId: SCIENCE, groupId: null });
  draft.chooseGroup({ kind: "group", id: A });
  assert.deepEqual(draft.choice, { trackId: SCIENCE, groupId: A });
});

test("several tracks ask for a track first; changing it drops a group of the other track", () => {
  const value = offer([program(SCIENCE, "Science", [group(A, "Group A", 3)]), program(ARTS, "Arts", [group(B, "Group B", null)])]);
  assert.equal(needsTrack(value), true);
  const draft = new EnrollmentDraft();
  draft.sync(value, null);
  assert.equal(draft.step, "track");
  assert.equal(draft.choice, null);
  draft.chooseTrack(SCIENCE);
  draft.chooseGroup({ kind: "group", id: A });
  assert.deepEqual(draft.choice, { trackId: SCIENCE, groupId: A });
  draft.back();
  assert.equal(draft.step, "track");
  assert.equal(draft.choice, null);
  draft.chooseTrack(ARTS);
  assert.equal(draft.group, null);
  draft.chooseTrack("33333333-3333-4333-8333-333333333333");
  assert.equal(draft.trackId, ARTS, "a track outside the offer is ignored");
});

test("a required group refuses no group; a level without groups joins without one only when permitted", () => {
  const draft = new EnrollmentDraft();
  draft.sync(offer([program(null, null, [group(A, "Group A", 3)])], { groupOptional: false }), null);
  draft.chooseGroup({ kind: "none" });
  assert.equal(draft.choice, null);
  draft.sync(offer([program(null, null, [])]), null);
  assert.deepEqual(draft.choice, { trackId: null, groupId: null });
  draft.sync(offer([program(null, null, [])], { groupOptional: false }), null);
  assert.equal(draft.choice, null);
});

test("a refreshed offer keeps the track and a group with room, and names a group that filled", () => {
  const draft = new EnrollmentDraft();
  const first = offer([program(SCIENCE, "Science", [group(A, "Group A", 1), group(B, "Group B", null)]), program(ARTS, "Arts", [])]);
  draft.sync(first, null);
  draft.chooseTrack(SCIENCE);
  draft.chooseGroup({ kind: "group", id: A });
  const sent = draft.choice;
  draft.sync(offer([program(SCIENCE, "Science", [group(A, "Group A", 0, true), group(B, "Group B", null)]), program(ARTS, "Arts", [])], { confirmation: SECOND }), sent);
  assert.equal(draft.trackId, SCIENCE);
  assert.equal(draft.step, "group");
  assert.equal(draft.group, null);
  assert.equal(draft.notice, ENROLLMENT_MESSAGES.groupFilled("Group A"));
  draft.chooseGroup({ kind: "group", id: B });
  const kept = draft.choice;
  draft.sync(offer([program(SCIENCE, "Science", [group(B, "Group B renamed", null)]), program(ARTS, "Arts", [])], { confirmation: SECOND }), kept);
  assert.deepEqual(draft.choice, { trackId: SCIENCE, groupId: B });
  assert.equal(draft.notice, null);
  draft.sync(offer([program(ARTS, "Arts", []), program("44444444-4444-4444-8444-444444444444", "Maths", [])]), kept);
  assert.equal(draft.step, "track");
  assert.equal(draft.notice, ENROLLMENT_MESSAGES.trackGone);
});

test("schedule and capacity labels", () => {
  assert.equal(scheduleLabel(group(A, "Group A", 3)), "Sun & Tue · 4:30 PM");
  assert.equal(scheduleLabel({ ...group(A, "A", 3), slots: [{ weekday: 3, startsAt: "09:05", location: null }, { weekday: 1, startsAt: "18:00", location: null }] }), "Mon · 6:00 PM · Wed · 9:05 AM");
  assert.equal(scheduleLabel({ ...group(A, "A", 3), slots: [] }), null);
  assert.equal(capacityLabel(group(A, "A", 3)), "3 seats left");
  assert.equal(capacityLabel(group(A, "A", 1)), "1 seat left");
  assert.equal(capacityLabel(group(A, "A", null)), null);
  assert.equal(capacityLabel(group(A, "A", 0, true)), "Full");
});

// The flow: explicit enrollment through the draft, refresh after a full group, ENTRY_CHANGED and retries.

const preview: InvitationPreviewResult = {
  ok: true,
  value: { kind: "booking", academy: { name: "Newton Academy", icon: "physics/orbit", bannerArtwork: "physics/atom", bannerColor: "#2f6fe0" }, startYear: 2026 },
};

function harness(resolve: JoinOutcome[], complete: JoinOutcome[]) {
  const calls: { op: "resolve" | "complete"; intent?: JoinIntent }[] = [];
  const next = (queue: JoinOutcome[]) => (queue.length > 1 ? queue.shift()! : queue[0]!);
  const join: JoinService = {
    resolve: async () => (calls.push({ op: "resolve" }), next(resolve)),
    complete: async (_invitation, intent) => (calls.push({ op: "complete", intent }), next(complete)),
  };
  const flow = new JoinFlow({
    join,
    preview: async () => preview,
    scope: new AccountScope("user-1"),
    invitation: { kind: "booking", token: "B".repeat(43), receivedAt: 1 },
    clear: async () => {},
  });
  return { flow, calls };
}

const connected: JoinOutcome = { ok: true, value: { result: "connected", academy: ACADEMY } };
const enrollState = (groups: JoinGroup[], confirmation = FIRST): JoinState => offer([program(SCIENCE, "Science", groups)], { confirmation, returning: true });

test("enrolling sends the reviewed confirmation with the drafted choice, and a lost answer repeats it unchanged", async () => {
  const { flow, calls } = harness([{ ok: true, value: enrollState([group(A, "Group A", 3)]) }], [{ ok: false, error: "network" }, connected]);
  flow.start();
  await flush();
  assert.equal(flow.enrollment?.kind, "booking");
  assert.equal(flow.enrollment?.returning, true);
  await flow.enroll();
  assert.equal(calls.length, 1, "nothing is sent without a choice");
  flow.draft.chooseGroup({ kind: "group", id: A });
  await flow.enroll();
  assert.equal(flow.phase, "enroll");
  assert.equal(flow.error, JOIN_MESSAGES.network);
  assert.equal(flow.pendingEnrollment, true);
  await flow.enroll({ trackId: SCIENCE, groupId: B });
  assert.equal(flow.pendingEnrollment, false);
  const intents = calls.filter((call) => call.op === "complete").map((call) => call.intent);
  assert.deepEqual(intents, [
    { intent: "enroll", confirmation: FIRST, trackId: SCIENCE, groupId: A },
    { intent: "enroll", confirmation: FIRST, trackId: SCIENCE, groupId: A },
  ]);
  assert.equal(flow.phase, "connected");
  assert.deepEqual(flow.joined, { academy: ACADEMY, alreadyConnected: false, artwork: "physics/atom", artworkColor: "#2f6fe0", startYear: 2026 });
});

test("a full group refreshes the offer in place, keeping the track and naming the group", async () => {
  const { flow, calls } = harness(
    [{ ok: true, value: enrollState([group(A, "Group A", 1), group(B, "Group B", null)]) }, { ok: true, value: enrollState([group(A, "Group A", 0, true), group(B, "Group B", null)], SECOND) }],
    [{ ok: true, value: { result: "group_full", academy: ACADEMY } }, connected],
  );
  flow.start();
  await flush();
  flow.draft.chooseGroup({ kind: "group", id: A });
  let shownWhileRefreshing = false;
  const unsubscribe = flow.subscribe(() => {
    if (flow.refreshing) shownWhileRefreshing = flow.enrollment !== null;
  });
  await flow.enroll();
  await flush();
  unsubscribe();
  assert.equal(shownWhileRefreshing, true, "the offer stays on screen while it refreshes");
  assert.equal(flow.phase, "enroll");
  assert.equal(flow.pendingEnrollment, false);
  assert.equal(flow.draft.trackId, SCIENCE);
  assert.equal(flow.draft.group, null);
  assert.equal(flow.draft.notice, ENROLLMENT_MESSAGES.groupFilled("Group A"));
  flow.draft.chooseGroup({ kind: "group", id: B });
  await flow.enroll();
  assert.deepEqual(calls.at(-1)?.intent, { intent: "enroll", confirmation: SECOND, trackId: SCIENCE, groupId: B });
  assert.equal(flow.phase, "connected");
});

test("ENTRY_CHANGED during enrollment shows the fresh offer and confirms only with its new confirmation", async () => {
  const fresh = enrollState([group(A, "Group A (renamed)", 2)], SECOND);
  const { flow, calls } = harness([{ ok: true, value: enrollState([group(A, "Group A", 3)]) }], [{ ok: false, error: "entry_changed", state: fresh }, connected]);
  flow.start();
  await flush();
  flow.draft.chooseGroup({ kind: "group", id: A });
  await flow.enroll();
  assert.equal(flow.phase, "enroll");
  assert.equal(flow.notice, JOIN_MESSAGES.choiceChanged);
  assert.deepEqual(flow.draft.choice, { trackId: SCIENCE, groupId: A }, "a compatible choice is kept");
  await flow.enroll();
  assert.deepEqual(calls.at(-1)?.intent, { intent: "enroll", confirmation: SECOND, trackId: SCIENCE, groupId: A });
  assert.equal(calls.filter((call) => call.op === "resolve").length, 1, "no redundant resolution");
});

test("retrying a failed group refresh preserves a newer draft choice", async () => {
  const { flow } = harness(
    [
      { ok: true, value: enrollState([group(A, "Group A", 1), group(B, "Group B", null)]) },
      { ok: false, error: "network" },
      { ok: true, value: enrollState([group(A, "Group A", 0, true), group(B, "Group B", null)], SECOND) },
    ],
    [{ ok: true, value: { result: "group_full", academy: ACADEMY } }],
  );
  flow.start();
  await flush();
  flow.draft.chooseGroup({ kind: "group", id: A });
  await flow.enroll();
  await flush();
  assert.equal(flow.phase, "failed");
  flow.draft.chooseGroup({ kind: "group", id: B });
  flow.retry();
  await flush();
  assert.deepEqual(flow.draft.choice, { trackId: SCIENCE, groupId: B });
  assert.equal(flow.draft.notice, null);
});

test("retrying a failed refresh preserves a partial track selection or a return to the track list", async () => {
  const value = offer([program(SCIENCE, "Science", [group(A, "Group A", 1)]), program(ARTS, "Arts", [group(B, "Group B", 2)])]);
  for (const back of [false, true]) {
    const { flow } = harness(
      [{ ok: true, value }, { ok: false, error: "network" }, { ok: true, value }],
      [{ ok: true, value: { result: "group_full", academy: ACADEMY } }],
    );
    flow.start();
    await flush();
    flow.draft.chooseTrack(SCIENCE);
    flow.draft.chooseGroup({ kind: "group", id: A });
    await flow.enroll();
    await flush();
    flow.draft.back();
    if (!back) flow.draft.chooseTrack(ARTS);
    flow.retry();
    await flush();
    assert.equal(flow.draft.step, back ? "track" : "group");
    assert.equal(flow.draft.trackId, back ? SCIENCE : ARTS);
    if (!back) assert.equal(flow.draft.group, null);
    assert.equal(flow.draft.notice, null);
  }
});
