export const description = "Announcement scenarios: drafts, schedules, academy/group/parent/staff announcements, instructor scope, reactions, edits and withdrawal";
export const writes = true;
export const params = {
  scenario: {
    description: "all builds every scenario; scope only assigns instructor publishing scope",
    choices: ["all", "scope"], default: "all",
  },
};

const EMOJIS = ["👍", "❤️", "😂", "😮", "🙏"];
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString();
const body = (text) => `${text}\n\nSynthetic announcement for development testing.`;

/**
 * Deterministic for one `--invocation`: announcement ids and idempotency keys come from ctx.key, so a retried run
 * replays instead of duplicating. Management scenarios act as the run's registered Owner (or Head Admin/Admin) and the
 * instructor scenario as a registered instructor, through `announcement-as`, so their real roles and scope apply.
 * Recipient read state and reactions use registered synthetic students, parent reports and staff only. Nothing is
 * sent outside Edra.
 */
export default async function run(ctx, { scenario }) {
  const staff = await ctx.call("staff", {});
  const manager = staff.find((account) => ["owner", "head_admin", "admin"].includes(account.role));
  const instructors = staff.filter((account) => account.role === "instructor");
  if (!manager || instructors.length < 1) throw new Error("The synthetic academy needs a registered manager and at least one registered instructor");
  const groups = await ctx.call("announcement-audience", { kind: "group" });
  const levels = await ctx.call("announcement-audience", { kind: "level" });
  if (groups.length < 2 || levels.length < 1) throw new Error("The synthetic academy needs at least two groups and one grade");
  const [groupA, groupB] = groups;
  const as = (label, account, command, args) => ctx.call("announcement-as.apply", { key: ctx.key(label), account: account.account, command, ...args });

  // Instructor publishing scope: the first instructor gets group A; a second instructor (if any) gets none.
  const [scoped, unscoped] = instructors;
  await as("scope:scoped", manager, "scope", { instructor: scoped.account, items: [{ kind: "group", id: groupA.id }] });
  if (unscoped) await as("scope:unscoped", manager, "scope", { instructor: unscoped.account, items: [] });
  const report = { manager: manager.account, scope: { scoped: scoped.account, group: groupA.label, unscoped: unscoped?.account ?? null } };
  if (scenario === "scope") return report;

  const sessions = await ctx.call("announcement-audience", { kind: "session" });
  const students = (await ctx.call("students", {})).map((student) => student.studentRecordId);
  const ids = {};
  const receipts = {};
  const save = async (name, author, announcement, action = "publish", scheduledFor = null) => {
    ids[name] = ctx.key(`announcement:${name}`);
    receipts[name] = await as(`save:${name}`, author, "save", { announcementId: ids[name], announcement: { mode: "students", delivery: "both", records: [], publishOn: null, ...announcement }, action, scheduledFor });
  };

  await save("draft", manager, { title: "Draft: end-of-term trip", body: body("Details to follow."), targets: [{ kind: "academy" }] }, "draft");
  await save("scheduled", manager, { title: "Exam week reminder", body: body("Exam week starts soon."), targets: [{ kind: "level", id: levels[0].id }] }, "schedule", day(1));
  await save("academy", manager, { title: "Welcome back", body: body("Classes resume this week."), targets: [{ kind: "academy" }] });
  await save("group", manager, {
    title: "Room change for today", body: body("Today's class moves to Room 4."), targets: [{ kind: "group", id: groupA.id }],
    records: sessions[0] ? [{ kind: "session", id: sessions[0].id }] : [],
  });
  await save("parents", manager, { title: "Parent meeting", body: body("Parents are invited on Thursday."), delivery: "parents", targets: [{ kind: "level", id: levels[0].id }] });
  await save("staff", manager, { title: "Staff meeting", body: body("Staff meeting at 5 PM."), mode: "staff", delivery: null, targets: [{ kind: "staff" }] });
  await save("overlap", manager, {
    title: "Revision session", body: body("Extra revision this weekend."), delivery: "students",
    targets: [{ kind: "group", id: groupA.id }, { kind: "group", id: groupB.id }, ...students.slice(0, 2).map((id) => ({ kind: "student", id }))],
  });
  await save("withdrawn", manager, { title: "Holiday notice", body: body("Sent by mistake."), targets: [{ kind: "group", id: groupB.id }] });
  await save("instructor", scoped, { title: "Homework reminder", body: body("Bring your workbook."), targets: [{ kind: "group", id: groupA.id }] });
  if (!ctx.apply) return { ...report, planned: Object.keys(ids) };

  const corrected = await as("correct:academy", manager, "correct", { announcementId: ids.academy, title: "Welcome back!", body: body("Classes resume this week. Timetables are on the calendar.") });
  receipts.withdrawn = await as("withdraw:withdrawn", manager, "withdraw", { announcementId: ids.withdrawn });
  if (corrected.state !== "published") throw new Error("The correction did not apply");

  // Every current record receives the academy-wide announcement, so registered students and their reports are recipients.
  const entries = students.slice(0, 6).flatMap((id, index) => [
    { kind: "student", id, read: index % 3 !== 2, emoji: index < 5 ? EMOJIS[index] : null },
    { kind: "parent", id, read: index % 2 === 0, emoji: index < 2 ? "🙏" : null },
  ]);
  if (entries.length) await ctx.call("announcement-activity.set", { announcementId: ids.academy, entries, key: ctx.key("activity:academy") });
  await ctx.call("announcement-activity.set", {
    announcementId: ids.staff, key: ctx.key("activity:staff"),
    entries: instructors.slice(0, 2).map((account, index) => ({ kind: "staff", account: account.account, read: index === 0, emoji: index === 0 ? "👍" : null })),
  });

  // Receipts carry each command's resulting state; where your own staff role can read an announcement, the staff read
  // adds its recipients, reactions and edit marker.
  const states = {};
  for (const [name, id] of Object.entries(ids)) {
    const current = await ctx.call("announcement", { announcementId: id }).catch(() => null);
    states[name] = current
      ? { id, state: current.state, recipients: current.recipients, reactions: current.reactions, edited: Boolean(current.editedAt) }
      : { id, state: receipts[name]?.state };
  }
  const expect = { draft: "draft", scheduled: "scheduled", academy: "published", group: "published", parents: "published", staff: "published",
    overlap: "published", withdrawn: "withdrawn", instructor: "published" };
  for (const [name, state] of Object.entries(expect)) {
    if (states[name].state !== state) throw new Error(`${name} is ${states[name].state}, expected ${state}`);
  }
  if ("edited" in states.academy && !states.academy.edited) throw new Error("The corrected announcement is not marked edited");
  return { ...report, announcements: states };
}
