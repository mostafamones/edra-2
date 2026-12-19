import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { classDate } from "../attendance/present.ts";
import { examPolicy, formatRemaining, moment, receiptView, reviewLock, startWindow, timeRange } from "../exams/overview.ts";
import { scheduleLabel } from "../joining/enrollment.ts";
import { accessTime } from "../lessons/access/accessModel.ts";
import { duration } from "../lessons/lessonPage.ts";
import { academyDateTime } from "../lessons/library.ts";
import { formatTime } from "../player/messages.ts";
import { recordDateTime } from "../results/present.ts";
import { dateLabel, examDate, workStamp } from "../work/work.ts";

// 2026-12-17T15:43:00Z is Thu 17:43 in Africa/Cairo (UTC+2).
const EVENING = "2026-12-17T15:43:00Z";
// 2026-12-16T22:00:00Z is Thu 00:00 in Africa/Cairo (UTC+2).
const MIDNIGHT = "2026-12-16T22:00:00Z";
// 2026-12-17T07:05:00Z is Thu 09:05 in Africa/Cairo (UTC+2).
const MORNING = "2026-12-17T07:05:00Z";
const NOW = "2026-12-17T10:00:00Z";
const NOW_MS = Date.parse(NOW);

describe("account 12/24-hour clock preference", () => {
  test("Work presenters respect hour12 and keep Africa/Cairo", () => {
    assert.equal(workStamp(EVENING, NOW_MS, true), "Thu 5:43pm");
    assert.equal(workStamp(EVENING, NOW_MS, false), "Thu 17:43");
    assert.equal(workStamp(MIDNIGHT, NOW_MS, true), "Thu 12:00am");
    assert.equal(workStamp(MIDNIGHT, NOW_MS, false), "Thu 00:00");
    assert.match(dateLabel(EVENING, true), /5:43\s*pm/i);
    assert.match(dateLabel(EVENING, false), /17:43/);
    assert.match(examDate({ action: "start", opensAt: null, closesAt: EVENING }, false).label, /^Last start .*17:43/);
  });

  test("Attendance presenter respects hour12 and keeps Africa/Cairo", () => {
    assert.equal(classDate(EVENING, true).time, "5:43 PM");
    assert.equal(classDate(EVENING, false).time, "17:43");
    assert.equal(classDate(MIDNIGHT, false).time, "00:00");
    assert.equal(classDate(MORNING, false).time, "09:05");
  });

  test("Results presenter respects hour12 and keeps Africa/Cairo", () => {
    assert.match(recordDateTime(EVENING, "Africa/Cairo", true), /5:43\s*pm/i);
    assert.match(recordDateTime(EVENING, "Africa/Cairo", false), /17:43/);
    assert.match(recordDateTime(MIDNIGHT, "Africa/Cairo", false), /00:00/);
  });

  test("Exam overview and receipt presenters respect hour12 and keep Africa/Cairo", () => {
    assert.equal(moment(EVENING, NOW, true), "5:43 PM");
    assert.equal(moment(EVENING, NOW, false), "17:43");
    assert.equal(moment("2026-12-18T15:43:00Z", NOW, false), "18 Dec, 17:43");
    assert.equal(timeRange("2026-12-17T19:00:00Z", "2026-12-17T20:00:00Z", true), "9:00–10:00 PM");
    assert.equal(timeRange("2026-12-17T19:00:00Z", "2026-12-17T20:00:00Z", false), "21:00–22:00");
    assert.equal(timeRange(MIDNIGHT, MORNING, false), "00:00–09:05");
    assert.deepEqual(startWindow({ opensAt: "2026-12-17T19:00:00Z", closesAt: "2026-12-17T20:00:00Z", serverNow: NOW }, false), {
      label: "Start today",
      value: "21:00–22:00",
    });
    assert.match(examPolicy({ timeLimitMinutes: 30, actualClosesAt: EVENING, serverNow: NOW }, false)[0]!, /closes at 17:43,/);
    const receipt = receiptView(
      { actualClosesAt: EVENING, phase: "open", serverNow: NOW, submission: null } as Parameters<typeof receiptView>[0],
      {
        serverNow: NOW,
        submission: { submittedAt: MORNING, reason: "submitted", source: "online" },
      } as unknown as Parameters<typeof receiptView>[1],
      false,
    );
    assert.equal(receipt?.closure, "Closes at 17:43");
    assert.equal(
      reviewLock({ result: { total: "10", maxScore: "10", corrected: false, correctedAt: null } as never, phase: "headroom", actualClosesAt: EVENING, serverNow: NOW }, false),
      "Waiting for solutions at 17:43",
    );
  });

  test("Lessons and joining presenters respect hour12 and keep Africa/Cairo", () => {
    assert.match(academyDateTime(EVENING, "en-US", true), /5:43\s*PM/);
    assert.match(academyDateTime(EVENING, "en-US", false), /17:43/);
    assert.match(accessTime(EVENING, "short", "en-US", true), /5:43\s*PM/);
    assert.match(accessTime(EVENING, "short", "en-US", false), /17:43/);
    assert.match(accessTime(MIDNIGHT, "short", "en-US", false), /00:00/);
    const group = {
      id: "g1",
      name: "Group A",
      full: false,
      seatsLeft: 3,
      slots: [{ weekday: 0, startsAt: "16:30", location: null }],
    };
    assert.equal(scheduleLabel(group, true), "Sun · 4:30 PM");
    assert.equal(scheduleLabel(group, false), "Sun · 16:30");
  });

  test("Duration displays remain unchanged", () => {
    assert.equal(formatTime(258), "4:18");
    assert.equal(formatTime(3725), "1:02:05");
    assert.equal(duration(428), "7:08");
    assert.equal(duration(3723), "1:02:03");
    assert.equal(formatRemaining(95_000), "1:35");
  });
});
