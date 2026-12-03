import { describe, expect, it } from "vitest";

import { sortEvents, studentCalendarEvents } from "./calendar";

// 2030-03-03 is a Sunday; Cairo is UTC+2 in March.
const days = ["2030-03-03", "2030-03-04", "2030-03-05", "2030-03-06", "2030-03-07", "2030-03-08", "2030-03-09"];
const academy = { name: "Academy", slug: "academy" };

describe("student calendar events", () => {
  it("places classes, overnight sessions and planned occurrences on Cairo dates", () => {
    const events = sortEvents(studentCalendarEvents(days, academy, {
      sessions: [{ id: "s", title: "Late class", startedAt: "2030-03-04T20:30:00Z", endsAt: "2030-03-04T22:30:00Z", live: false, location: "Room" }],
      planned: [{ scheduleId: "p", title: "Weekly", day: "2030-03-06", startsAt: "17:00:00", endsAt: "18:30:00", location: null }, { scheduleId: "p", title: "Weekly", day: "2030-03-10", startsAt: "17:00:00", endsAt: "18:30:00", location: null }],
    }, null));
    expect(events.map((event) => [event.day, event.start, event.end, event.kind, event.href])).toEqual([
      ["2030-03-04", 22 * 60 + 30, 1440, "class", null],
      ["2030-03-05", 0, 30, "class", null],
      ["2030-03-06", 17 * 60, 18 * 60 + 30, "class", null],
    ]);
  });

  it("links deadlines and exam windows to their detail pages, keeping an opening-only exam an opening", () => {
    const events = studentCalendarEvents(days, academy, null, {
      assignments: [{ id: "a", title: "Homework", dueAt: "2030-03-05T21:59:00Z" }, { id: "late", title: "Outside", dueAt: "2030-03-20T10:00:00Z" }],
      exams: [
        { id: "short", title: "Quiz", opensAt: "2030-03-06T08:00:00Z", closesAt: "2030-03-06T09:00:00Z" },
        { id: "long", title: "Week exam", opensAt: "2030-03-03T08:00:00Z", closesAt: "2030-03-04T08:00:00Z" },
        { id: "open", title: "Open", opensAt: "2030-03-07T08:00:00Z", closesAt: null },
      ],
    });
    const byId = (id: string) => events.filter((event) => event.id.startsWith(id));
    expect(byId("assignment:a")).toMatchObject([{ day: "2030-03-05", start: 23 * 60 + 59, allDay: true, href: "/academy/assignments/a" }]);
    expect(byId("assignment:late")).toEqual([]);
    expect(byId("exam:short")).toMatchObject([{ day: "2030-03-06", start: 600, end: 660, allDay: false, href: "/academy/exams/short" }]);
    expect(byId("exam:long").map((event) => [event.day, event.allDay])).toEqual([["2030-03-03", true], ["2030-03-04", true]]);
    expect(byId("exam:open")).toMatchObject([{ day: "2030-03-07", start: 600, end: 630, closesAt: null }]);
  });
});
